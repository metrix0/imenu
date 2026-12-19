import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { query } from "@/lib/database/sql";
import { checkWahaPhoneExists, sendWahaOrderOptions, sendWahaText } from "@/lib/services/wahaClient";
import { getRestaurantTemplateData, getWhatsAppTemplates, buildRestaurantTemplateVariables, renderWhatsAppTemplate } from "@/lib/services/whatsappMessageTemplates";
import { sendOrderNotification, notifyOrderStatusUpdate, handleOrderNotificationReply, normalizeNotificationPhone } from "./whatsappNotification";
jest.mock("@/lib/addons/access",()=>({hasIMenuPlusAccess:jest.fn()}));
jest.mock("@/lib/database/sql",()=>({query:jest.fn()}));
jest.mock("@/lib/services/wahaClient",()=>({checkWahaPhoneExists:jest.fn(),sendWahaOrderOptions:jest.fn(),sendWahaText:jest.fn()}));
jest.mock("@/lib/services/whatsappMessageTemplates",()=>({getRestaurantTemplateData:jest.fn(),getWhatsAppTemplates:jest.fn(),buildRestaurantTemplateVariables:jest.fn(),renderWhatsAppTemplate:jest.fn()}));
const id="12345678-1234-1234-1234-123456789abc";
let order:any, recent:boolean, claims:Set<string>, sentRow:any;
beforeEach(()=>{
    jest.clearAllMocks(); recent=true;claims=new Set();sentRow=null;
    order={id,restaurant_id:"restaurant",display_id:12,customer_phone:"19999999999",customer_name:"Ana",is_delivery:"entrega",
        status:"delivering",total_cents:4000,session_name:"session",connection_status:"WORKING",desired_state:"connected",
        addon_status:"active",current_period_ends_at:null,enabled:true};
    (hasIMenuPlusAccess as jest.Mock).mockImplementation(async()=>order.addon_status==="active");
    (checkWahaPhoneExists as jest.Mock).mockResolvedValue({ numberExists: true, chatId: "123@lid" });
    (getRestaurantTemplateData as jest.Mock).mockResolvedValue({name:"Loja"});
    (getWhatsAppTemplates as jest.Mock).mockResolvedValue({status_notification:"template"});
    (buildRestaurantTemplateVariables as jest.Mock).mockImplementation((_,extra)=>extra);
    (renderWhatsAppTemplate as jest.Mock).mockImplementation((_,vars)=>vars.STATUS_DO_PEDIDO);
    (sendWahaOrderOptions as jest.Mock).mockResolvedValue({id:"provider"});
    (sendWahaText as jest.Mock).mockResolvedValue({id:"reply"});
    (query as jest.Mock).mockImplementation(async(sql:string,params:any[])=>{
        if(sql.includes("FROM orders o"))return {rows:[order]};
        if(sql.includes("AS excluded"))return {rows:[{excluded:false}]};
        if(sql.includes("SELECT chat_id FROM whatsapp_conversations"))return {rows:recent && params[1].includes("123@lid") ? [{chat_id:"123@lid"}] : []};
        if(sql.includes("SELECT status FROM whatsapp_outbound"))return {rows:[]};
        if(sql.includes("FROM order_items"))return {rows:[{name:"Pizza",quantity:2}]};
        if(sql.includes("JOIN orders o"))return {rows:sentRow?[sentRow]:[]};
        if(sql.includes("INSERT INTO whatsapp_outbound")){
            if(claims.has(params[0]))return {rows:[],rowCount:0};
            claims.add(params[0]);return {rows:[{}],rowCount:1};
        }
        return {rows:[],rowCount:1};
    });
});
test("normalizes local and international Brazilian phones",()=>{
    expect(normalizeNotificationPhone("(19) 99999-9999")).toBe("5519999999999");
    expect(normalizeNotificationPhone("invalid")).toBeNull();
});
test.each(["5511987654321", "551187654321"])("finds the same recent customer with or without the ninth digit (%s)", async (phone) => {
    order.customer_phone = phone;
    order.status = "preparing";
    order.accepted_enabled = true;

    expect(await sendOrderNotification(id, "accepted")).toMatchObject({ sent: true });
    expect(checkWahaPhoneExists).toHaveBeenCalledWith("session", phone);
    expect(sendWahaText).toHaveBeenCalledWith("session", "123@lid", expect.any(String));
});
test("finds a recent conversation using the verified phone chat's other domain", async () => {
    const verifiedPhone = "551187654321";
    order.customer_phone = "5511987654321";
    (checkWahaPhoneExists as jest.Mock).mockResolvedValue({ numberExists: true, chatId: verifiedPhone + "@s.whatsapp.net" });
    const original = (query as jest.Mock).getMockImplementation()!;
    (query as jest.Mock).mockImplementation((sql: string, params: any[]) =>
        sql.includes("SELECT chat_id FROM whatsapp_conversations")
            ? Promise.resolve({ rows: params[1].includes(verifiedPhone + "@c.us") ? [{ chat_id: verifiedPhone + "@c.us" }] : [] })
            : original(sql, params));

    expect(await sendOrderNotification(id, "ready")).toMatchObject({ sent: true });
    expect(sendWahaOrderOptions).toHaveBeenCalledWith("session", verifiedPhone + "@c.us", expect.any(String), expect.any(Array));
});
test("does not send to an unregistered number even if protection is disabled", async () => {
    order.without_recent_interaction = true;
    (checkWahaPhoneExists as jest.Mock).mockResolvedValue({ numberExists: false, chatId: null });

    await expect(sendOrderNotification(id, "ready")).rejects.toMatchObject({ status: 409 });
    expect(sendWahaOrderOptions).not.toHaveBeenCalled();
    expect(claims.size).toBe(0);
});
test.each(["done","canceled"])("does not automatically notify status %s",async(status)=>{
    await notifyOrderStatusUpdate(id,status);expect(query).not.toHaveBeenCalled();
});
test("requires Plus on the server",async()=>{
    order.addon_status="pending";await expect(sendOrderNotification(id,"ready")).rejects.toMatchObject({status:402});
    expect(sendWahaOrderOptions).not.toHaveBeenCalled();
});
test.each(["no interaction","toggle disabled"])("skips automatic send: %s",async(condition)=>{
    if(condition==="no interaction")recent=false;else order.enabled=false;
    expect(await sendOrderNotification(id,"ready")).toEqual({skipped:true});
    expect(sendWahaOrderOptions).not.toHaveBeenCalled();
});
test("requires confirmation for manual notification outside thirty days",async()=>{
    recent=false;expect(await sendOrderNotification(id,"arrival")).toEqual({confirmationRequired:true});
    expect(sendWahaOrderOptions).not.toHaveBeenCalled();
    expect(await sendOrderNotification(id,"arrival",true)).toMatchObject({sent:true});
});
test.each(["ready", "accepted", "arrival"] as const)("uses a thirty-day interaction window for %s notifications",async(kind)=>{
    order.accepted_enabled=true;
    if(kind==="accepted")order.status="preparing";
    await sendOrderNotification(id,kind);
    const conversationQuery=(query as jest.Mock).mock.calls.find(([sql])=>sql.includes("FROM whatsapp_conversations"));
    expect(conversationQuery?.[0]).toContain("last_inbound_at >= NOW()-INTERVAL '30 days'");
});
test("automatically sends manual notification with recent interaction",async()=>{
    expect(await sendOrderNotification(id,"arrival")).toMatchObject({sent:true});
});
test("claims only once for concurrent requests and repeated status transitions",async()=>{
    await Promise.all([sendOrderNotification(id,"ready"),sendOrderNotification(id,"ready")]);
    await notifyOrderStatusUpdate(id,"delivering");
    expect(sendWahaOrderOptions).toHaveBeenCalledTimes(1);
});
test("arrival has a separate dedupe key and includes order details",async()=>{
    await sendOrderNotification(id,"ready");await sendOrderNotification(id,"arrival");
    expect(sendWahaOrderOptions).toHaveBeenCalledTimes(2);
    expect((sendWahaOrderOptions as jest.Mock).mock.calls[1][2]).toContain("2x Pizza");
    expect((sendWahaOrderOptions as jest.Mock).mock.calls[1][3][0].title).toBe("Já peguei o pedido");
});
test("balcao gets the pickup response",async()=>{
    order.is_delivery="balcao";await sendOrderNotification(id,"ready");
    expect((sendWahaOrderOptions as jest.Mock).mock.calls[0][3][0].title).toBe("Estou indo buscar");
});
test("uncertain provider failure is not retried",async()=>{
    (sendWahaOrderOptions as jest.Mock).mockRejectedValueOnce(new Error("timeout"));
    await expect(sendOrderNotification(id,"ready")).rejects.toMatchObject({status:502});
    await sendOrderNotification(id,"ready");expect(sendWahaOrderOptions).toHaveBeenCalledTimes(1);
});
test("rejects another customer and deduplicates valid acknowledgements",async()=>{
    sentRow={chat_id:"123@lid",customer_phone:order.customer_phone,is_delivery:"entrega"};
    const reply="order_reply:"+id+":ready:thanks";
    await handleOrderNotificationReply("restaurant","session","other@lid",reply,"5511888888888");
    expect(sendWahaText).not.toHaveBeenCalled();
    await handleOrderNotificationReply("restaurant","session","123@lid",reply,order.customer_phone);
    await handleOrderNotificationReply("restaurant","session","123@lid",reply,order.customer_phone);
    expect(sendWahaText).toHaveBeenCalledTimes(1);
});

test("suppresses order notifications while the restaurant is paused", async () => {
    order.paused_at = "2026-12-04T12:00:00Z";
    expect(await sendOrderNotification(id,"ready")).toEqual({ skipped: true });
    expect(sendWahaOrderOptions).not.toHaveBeenCalled();
});

test.each(["entrega", "balcao"])("sends automatic %s notification without recent interaction only when opted in", async (delivery) => {
    recent = false;
    order.is_delivery = delivery;
    order.without_recent_interaction = false;
    expect(await sendOrderNotification(id, "ready")).toEqual({ skipped: true });
    order.without_recent_interaction = true;
    expect(await sendOrderNotification(id, "ready")).toMatchObject({ sent: true });
    expect(sendWahaOrderOptions).toHaveBeenCalledTimes(1);
    expect((sendWahaOrderOptions as jest.Mock).mock.calls[0][1]).toBe("123@lid");
    expect(await sendOrderNotification(id, "ready")).toMatchObject({ duplicate: true });
});

test("the restriction override does not enable automatic notifications or bypass manual confirmation", async () => {
    recent = false;
    order.without_recent_interaction = true;
    order.enabled = false;
    expect(await sendOrderNotification(id, "ready")).toEqual({ skipped: true });
    expect(await sendOrderNotification(id, "arrival")).toEqual({ confirmationRequired: true });
    expect(sendWahaOrderOptions).not.toHaveBeenCalled();
});

test("preserves existing default: acceptance off and dispatch on", async () => {
    order.status = "preparing";
    await notifyOrderStatusUpdate(id, "preparing");
    expect(checkWahaPhoneExists).not.toHaveBeenCalled();
    expect(sendWahaText).not.toHaveBeenCalled();
    order.status = "delivering";
    await notifyOrderStatusUpdate(id, "delivering");
    expect(sendWahaOrderOptions).toHaveBeenCalledTimes(1);
});

test.each(["entrega", "balcao"])("acceptance works independently of dispatch for %s", async (delivery) => {
    order.is_delivery = delivery;
    order.status = "preparing";
    order.accepted_enabled = true;
    order.ready_enabled = false;
    await Promise.all([notifyOrderStatusUpdate(id, "preparing"), notifyOrderStatusUpdate(id, "preparing")]);
    expect(sendWahaText).toHaveBeenCalledTimes(1);
    expect((sendWahaText as jest.Mock).mock.calls[0][2]).toContain("foi aceito e está sendo preparado");
    order.status = "delivering";
    await notifyOrderStatusUpdate(id, "delivering");
    expect(sendWahaOrderOptions).not.toHaveBeenCalled();
});

test("acceptance and dispatch have independent dedupe keys", async () => {
    order.accepted_enabled = true;
    order.status = "preparing";
    await notifyOrderStatusUpdate(id, "preparing");
    order.status = "delivering";
    await notifyOrderStatusUpdate(id, "delivering");
    expect(sendWahaText).toHaveBeenCalledTimes(1);
    expect(sendWahaOrderOptions).toHaveBeenCalledTimes(1);
    expect(claims).toEqual(new Set(["order:" + id + ":accepted", "order:" + id + ":ready"]));
});

test("acceptance honors the master switch, Plus, and the seven-day restriction", async () => {
    order.status = "preparing";
    order.accepted_enabled = true;
    order.enabled = false;
    expect(await sendOrderNotification(id, "accepted")).toEqual({ skipped: true });
    order.enabled = true;
    order.addon_status = "pending";
    await expect(sendOrderNotification(id, "accepted")).rejects.toMatchObject({ status: 402 });
    order.addon_status = "active";
    recent = false;
    expect(await sendOrderNotification(id, "accepted")).toEqual({ skipped: true });
    expect(sendWahaText).not.toHaveBeenCalled();
    order.without_recent_interaction = true;
    expect(await sendOrderNotification(id, "accepted")).toMatchObject({ sent: true });
});

test("disabling dispatch does not affect manual arrival", async () => {
    order.ready_enabled = false;
    expect(await sendOrderNotification(id, "ready")).toEqual({ skipped: true });
    expect(await sendOrderNotification(id, "arrival")).toMatchObject({ sent: true });
});

test("excluded customer does not receive automatic notifications", async () => {
    const original = (query as jest.Mock).getMockImplementation()!;
    (query as jest.Mock).mockImplementation((sql: string, params: unknown[]) =>
        sql.includes("AS excluded") ? Promise.resolve({ rows: [{ excluded: true }] }) : original(sql, params));
    expect(await sendOrderNotification(id,"ready")).toEqual({skipped:true});
    expect(sendWahaOrderOptions).not.toHaveBeenCalled();
});

test("excluded numbers remain available for explicit manual arrival notification", async () => {
    const original = (query as jest.Mock).getMockImplementation()!;
    (query as jest.Mock).mockImplementation((sql: string, params: unknown[]) =>
        sql.includes("AS excluded") ? Promise.resolve({ rows: [{ excluded: true }] }) : original(sql, params));
    expect(await sendOrderNotification(id,"arrival")).toMatchObject({sent:true});
});
