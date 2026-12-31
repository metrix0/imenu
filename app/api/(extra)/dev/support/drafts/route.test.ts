import { GET, POST } from "./route";
import { authorize } from "@/lib/dev/authorize";
import { query, withTransaction } from "@/lib/database/sql";
import { sendTrackedSupportText, markSupportHumanTakeover, generateSupportReplyDraft } from "@/lib/services/supportWhatsApp";

jest.mock("@/lib/dev/authorize", () => ({authorize:jest.fn()}));
jest.mock("@/lib/database/sql", () => ({query:jest.fn(),withTransaction:jest.fn()}));
jest.mock("@/lib/services/supportWhatsApp", () => ({sendTrackedSupportText:jest.fn(),markSupportHumanTakeover:jest.fn(),generateSupportReplyDraft:jest.fn()}));
const id="30000000-0000-4000-8000-000000000001";
const originalUrl=process.env.IMENU_SUPPORT_PUBLIC_URL;
const lockedQuery=jest.fn();
const requestId="30000000-0000-4000-8000-000000000002";
const draft={id,review_status:"pending",reply_text:"Resposta editada",conversation_id:"conversation",session_name:"imenu-blast",chat_id:"5511999999999@c.us"};
function post(action:string){return POST(new Request("https://example.com/api/dev/support/drafts",{method:"POST",body:JSON.stringify({id,action})}));}
beforeEach(()=>{
 jest.resetAllMocks();
 process.env.IMENU_SUPPORT_PUBLIC_URL="https://www.imenuapp.com.br";
 (authorize as jest.Mock).mockResolvedValue(null);
 (withTransaction as jest.Mock).mockImplementation(callback=>callback({query:lockedQuery}));
 lockedQuery.mockResolvedValue({rows:[draft],rowCount:1});
 (sendTrackedSupportText as jest.Mock).mockResolvedValue(true);
 (query as jest.Mock).mockResolvedValue({rows:[{total:1}],rowCount:1});
});
afterAll(()=>{if(originalUrl===undefined)delete process.env.IMENU_SUPPORT_PUBLIC_URL;else process.env.IMENU_SUPPORT_PUBLIC_URL=originalUrl;});
it("sends the saved text to the draft's WhatsApp session before marking approved",async()=>{
 const response=await post("approve");
 expect(response.status).toBe(200);
 expect(await response.json()).toEqual({ok:true,sent:true});
 expect(lockedQuery).toHaveBeenCalledWith(expect.stringContaining("FOR UPDATE OF d"),[id]);
 expect(sendTrackedSupportText).toHaveBeenCalledWith({conversationId:"conversation",sessionName:"imenu-blast",chatId:draft.chat_id,text:draft.reply_text,dedupeKey:`support:draft:${id}`,replaceUnsentText:true});
 expect(lockedQuery.mock.calls[1][0]).toContain("review_status='approved'");
 expect((sendTrackedSupportText as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan(lockedQuery.mock.invocationCallOrder[1]);
});
it("does not send an already approved draft again",async()=>{
 lockedQuery.mockResolvedValue({rows:[{...draft,review_status:"approved"}]});
 expect((await post("approve")).status).toBe(409);
 expect(sendTrackedSupportText).not.toHaveBeenCalled();
});
it.each(["failed","blocked"])("leaves approval pending if delivery is %s",async kind=>{
 const log=jest.spyOn(console,"error").mockImplementation(()=>{});
 if(kind==="failed")(sendTrackedSupportText as jest.Mock).mockRejectedValue(new Error("WAHA unavailable"));
 else (sendTrackedSupportText as jest.Mock).mockResolvedValue(false);
 expect((await post("approve")).status).toBe(500);
 expect(lockedQuery).toHaveBeenCalledTimes(1);
 log.mockRestore();
});
it("rejects without sending WhatsApp",async()=>{
 expect((await post("reject")).status).toBe(200);
 expect(sendTrackedSupportText).not.toHaveBeenCalled();
 expect(query).toHaveBeenCalledWith(expect.stringContaining("review_status='pending'"),[id,"rejected"]);
});
it("keeps production and authorization guards",async()=>{
 process.env.IMENU_SUPPORT_PUBLIC_URL="http://localhost:3000";
 expect((await post("approve")).status).toBe(403);
 (authorize as jest.Mock).mockResolvedValue(new Response(null,{status:401}));
 expect((await post("approve")).status).toBe(401);
 expect(sendTrackedSupportText).not.toHaveBeenCalled();
});
it("loads inbound and delivered outbound context in chronological order",async()=>{
 const response=await GET(new Request(`https://example.com/api/dev/support/drafts?id=${id}`));
 expect(response.status).toBe(200);
 const sql=(query as jest.Mock).mock.calls[0][0];
 expect(sql).toContain("m.direction='inbound' OR m.send_status='sent'");
 expect(sql).toContain("LIMIT 40");
 expect(sql).toContain("ORDER BY created_at,id");
 expect((query as jest.Mock).mock.calls[0][1]).toEqual([id]);
});
it("lists the latest draft per contact with a matching distinct count",async()=>{
 const response=await GET(new Request("https://example.com/api/dev/support/drafts?status=pending&page=1"));
 expect(response.status).toBe(200);
 expect((query as jest.Mock).mock.calls[0][0]).toContain("DISTINCT ON (session_name,chat_id)");
 expect((query as jest.Mock).mock.calls[1][0]).toContain("DISTINCT ON(session_name,chat_id) id,conversation_id,session_name,chat_id,review_status");
 expect((query as jest.Mock).mock.calls[0][0]).not.toContain("FROM support_ai_reply_drafts WHERE review_status");
 expect((query as jest.Mock).mock.calls[0][0]).toContain("WHERE d.review_status=$1");
 expect((query as jest.Mock).mock.calls[0][0]).toContain("last_msg.created_at > d.created_at");
 expect((query as jest.Mock).mock.calls[0][0]).toContain("last_msg.direction='outbound' AND last_msg.model IS NULL");
 expect((query as jest.Mock).mock.calls[0][0]).toContain("ORDER BY sm.created_at DESC,sm.id DESC LIMIT 1");
 expect((query as jest.Mock).mock.calls[0][0]).toContain("last_msg.dedupe_key LIKE 'support:human:%'");
 expect((query as jest.Mock).mock.calls[0][0]).toMatch(/sm\.send_status\s*=\s*'sent'/);
 expect((query as jest.Mock).mock.calls[0][0]).toContain("a.product_key='ia_plus'");
 expect((query as jest.Mock).mock.calls[0][0]).toContain("public.imenu_plus_has_access(a, NOW())");
 expect((query as jest.Mock).mock.calls[0][0]).toContain("ORDER BY plus DESC,attended ASC,d.created_at DESC");
 expect((query as jest.Mock).mock.calls[0][1]).toEqual(["pending",25,25]);
});

it("sends a human reply through the original WhatsApp session",async()=>{
 (query as jest.Mock).mockResolvedValueOnce({rows:[{id,chat_id:"imenu-blast:5511999999999@lid",mode:"human"}]});
 const response=await POST(new Request("https://example.com/api/dev/support/drafts",{method:"POST",
  body:JSON.stringify({id,action:"send_human_message",text:"Resposta manual",requestId})}));
 expect(response.status).toBe(200);
 expect(await response.json()).toEqual({ok:true,sent:true});
 expect(sendTrackedSupportText).toHaveBeenCalledWith({
  conversationId:id,sessionName:"imenu-blast",chatId:"5511999999999@lid",
  text:"Resposta manual",dedupeKey:`support:human:${id}:${requestId}`,
 });
});
it("rejects replies if the conversation is not in human mode",async()=>{
 (query as jest.Mock).mockResolvedValueOnce({rows:[{id,chat_id:"5511999999999@c.us",mode:"ai"}]});
 const response=await POST(new Request("https://example.com/api/dev/support/drafts",{method:"POST",
  body:JSON.stringify({id,action:"send_human_message",text:"Resposta",requestId})}));
 expect(response.status).toBe(409);
 expect(sendTrackedSupportText).not.toHaveBeenCalled();
});
it("rejects invalid message requests before sending",async()=>{
 const response=await POST(new Request("https://example.com/api/dev/support/drafts",{method:"POST",
  body:JSON.stringify({id,action:"send_human_message",text:"",requestId})}));
 expect(response.status).toBe(400);
 expect(query).not.toHaveBeenCalled();
 expect(sendTrackedSupportText).not.toHaveBeenCalled();
});
it("loads a human handoff conversation without requiring an AI draft",async()=>{
 const response=await GET(new Request(`https://example.com/api/dev/support/drafts?conversation_id=${id}`));
 expect(response.status).toBe(200);
 expect(query).toHaveBeenCalledWith(expect.stringContaining("m.conversation_id=$1"),[id]);
 const sql=(query as jest.Mock).mock.calls[0][0];
 expect(sql).toContain("FROM support_messages m");
 expect(sql).not.toContain("JOIN support_ai_reply_drafts");
 expect(sql).toContain("m.direction='inbound' OR m.send_status='sent'");
});
it("rejects invalid conversation IDs without querying messages",async()=>{
 const response=await GET(new Request("https://example.com/api/dev/support/drafts?conversation_id=invalid"));
 expect(response.status).toBe(400);
 expect(query).not.toHaveBeenCalled();
});
it("requires admin authorization before exposing conversation context",async()=>{
 (authorize as jest.Mock).mockResolvedValue(new Response(null,{status:403}));
 const response=await GET(new Request(`https://example.com/api/dev/support/drafts?conversation_id=${id}`));
 expect(response.status).toBe(403);
 expect(query).not.toHaveBeenCalled();
});

it.each([true,false])("requires a sent handoff offer before sending from AI mode (offer=%s)",async hasOffer=>{
 (query as jest.Mock).mockResolvedValueOnce({rows:[{id,chat_id:"5511999999999@c.us",mode:"ai"}]})
  .mockResolvedValueOnce({rows:hasOffer?[{exists:1}]:[],rowCount:hasOffer?1:0});
 const response=await POST(new Request("https://example.com/api/dev/support/drafts",{method:"POST",
  body:JSON.stringify({id,action:"send_human_message",text:"Resposta manual",requestId,possibleHandoff:true})}));
 expect(response.status).toBe(hasOffer?200:409);
 if(hasOffer){
  expect(sendTrackedSupportText).toHaveBeenCalledWith({conversationId:id,sessionName:"imenu-support",chatId:"5511999999999@c.us",text:"Resposta manual",dedupeKey:`support:human:${id}:${requestId}`});
  expect(markSupportHumanTakeover).toHaveBeenCalledWith({sessionName:"imenu-support",chatId:"5511999999999@c.us"});
  expect((sendTrackedSupportText as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan((markSupportHumanTakeover as jest.Mock).mock.invocationCallOrder[0]);
 }else{
  expect(sendTrackedSupportText).not.toHaveBeenCalled();
  expect(markSupportHumanTakeover).not.toHaveBeenCalled();
 }
});
it("does not take over a possible handoff if sending is blocked",async()=>{
 (query as jest.Mock).mockResolvedValueOnce({rows:[{id,chat_id:"5511999999999@c.us",mode:"ai"}]})
  .mockResolvedValueOnce({rows:[{exists:1}],rowCount:1});
 (sendTrackedSupportText as jest.Mock).mockResolvedValue(false);
 const response=await POST(new Request("https://example.com/api/dev/support/drafts",{method:"POST",
  body:JSON.stringify({id,action:"send_human_message",text:"Resposta manual",requestId,possibleHandoff:true})}));
 expect(response.status).toBe(409);
 expect(markSupportHumanTakeover).not.toHaveBeenCalled();
});

it("returns the live conversation identity and mode for either context type", async () => {
 for (const key of ["id", "conversation_id"]) {
  (query as jest.Mock).mockResolvedValueOnce({rows:[]}).mockResolvedValueOnce({rows:[{id,mode:"ai"}]});
  const response = await GET(new Request(`https://example.com/api/dev/support/drafts?${key}=${id}`));
  expect(await response.json()).toEqual({messages:[],conversation:{id,mode:"ai"}});
 }
});


it("generates an editable AI answer without taking over or sending, including preview",async()=>{
 process.env.IMENU_SUPPORT_PUBLIC_URL="https://preview.imenuapp.com.br";
 (generateSupportReplyDraft as jest.Mock).mockResolvedValue("Resposta da IA");
 const response=await POST(new Request("https://preview.imenuapp.com.br/api/dev/support/drafts",{method:"POST",body:JSON.stringify({id,action:"generate_ai_answer"})}));
 expect(response.status).toBe(200);
 expect(await response.json()).toEqual({text:"Resposta da IA"});
 expect(generateSupportReplyDraft).toHaveBeenCalledWith(id,"https://preview.imenuapp.com.br");
 expect(sendTrackedSupportText).not.toHaveBeenCalled();
 expect(markSupportHumanTakeover).not.toHaveBeenCalled();
});


it("requires developer authorization before returning attachment bytes",async()=>{
 (authorize as jest.Mock).mockResolvedValue(new Response(null,{status:401}));
 const response=await GET(new Request("https://example.com/api/dev/support/drafts?media_id="+id));
 expect(response.status).toBe(401);
 expect(query).not.toHaveBeenCalled();
});
it("serves unexpired attachment bytes privately",async()=>{
 (query as jest.Mock).mockResolvedValueOnce({rows:[{data:Buffer.from("fixture"),mimetype:"image/png",filename:"fixture.png",originalBody:""}]});
 const response=await GET(new Request("https://example.com/api/dev/support/drafts?media_id="+id));
 expect(response.status).toBe(200);
 expect(response.headers.get("Content-Type")).toBe("image/png");
 expect(response.headers.get("Cache-Control")).toContain("no-store");
 expect(await response.text()).toBe("fixture");
 expect(query).toHaveBeenCalledWith(expect.stringContaining("expires_at>NOW()"),[id]);
});

describe("first human reply", () => {
    const token = "1798731990.000001";
    function reply() {
        (query as jest.Mock).mockResolvedValueOnce({ rows: [{ id, chat_id: "5511999999999@c.us", mode: "human" }] });
        return POST(new Request("https://example.com/api/dev/support/drafts", { method: "POST", body: JSON.stringify({
            id, action: "send_human_message", text: "Olá! Sou a Júlia do iMenu. Já estou verificando.", requestId, introSession: token,
        }) }));
    }

    it("only returns an introduction session before the first manual answer, without sending", async () => {
        const response = await GET(new Request(`https://example.com/api/dev/support/drafts?conversation_id=${id}`));
        expect(response.status).toBe(200);
        const sql = (query as jest.Mock).mock.calls[1][0];
        expect(sql).toContain("c.mode='human' AND c.last_human_reply_at IS NULL");
        expect(sql).toContain("c.human_started_at");
        expect(sql).toContain("sent.send_status IN ('sent','pending')");
        expect(sql).toContain("sent.dedupe_key LIKE 'support:human:%'");
        expect(sendTrackedSupportText).not.toHaveBeenCalled();
    });

    it("sends the reviewed greeting and reply together, once", async () => {
        lockedQuery.mockResolvedValueOnce({ rows: [{ locked: true }] }).mockResolvedValueOnce({ rows: [{ token }] });
        expect((await reply()).status).toBe(200);
        expect(sendTrackedSupportText).toHaveBeenCalledTimes(1);
        expect(sendTrackedSupportText).toHaveBeenCalledWith(expect.objectContaining({
            text: "Olá! Sou a Júlia do iMenu. Já estou verificando.", dedupeKey: `support:human:${id}:${requestId}`, humanIntroduction: true,
        }));
    });

    it("rejects a second introduction while the first send is in flight", async () => {
        lockedQuery.mockResolvedValueOnce({ rows: [{ locked: false }] });
        expect((await reply()).status).toBe(409);
        expect(sendTrackedSupportText).not.toHaveBeenCalled();
    });

    it.each([true, false])("stale session checks sent receipt before a retry (%s)", async sent => {
        lockedQuery.mockResolvedValueOnce({ rows: [{ locked: true }] }).mockResolvedValueOnce({ rows: [{ token: null }] })
            .mockResolvedValueOnce({ rowCount: sent ? 1 : 0 });
        expect((await reply()).status).toBe(sent ? 200 : 409);
        expect(sendTrackedSupportText).not.toHaveBeenCalled();
    });
});
