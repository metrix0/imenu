import { isSupportContactExcluded } from "@/lib/services/supportExclusions";
import sharp from "sharp";
import { checkWahaPhoneExists, findWahaSentTextSince, getWahaRecentTextHistory, requestWahaPairingCode, sendWahaImage, sendWahaVideo, setWahaSessionPresence, sendWahaList, sendWahaPoll, isWahaListRejected473, ensureWahaSession, WahaPollVotesUnavailableError } from "./wahaClient";
jest.mock("@/lib/services/supportExclusions", () => ({ isSupportContactExcluded: jest.fn() }));
jest.mock("@/lib/services/wahaAlerts", () => ({
  ...jest.requireActual("@/lib/services/wahaAlerts"),
  resolveOfficialWahaFailure: jest.fn(),
}));
const originalFetch = global.fetch;
beforeEach(() => { (isSupportContactExcluded as jest.Mock).mockResolvedValue(false); });
afterEach(() => {
  global.fetch = originalFetch;
});
test.each(["online", "offline"] as const)("sets only the specified WAHA session %s", async presence => {
    process.env.WAHA_API_URL = "http://waha.test";
    process.env.WAHA_API_KEY = "test-only";
    const fetchMock = jest.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    global.fetch = fetchMock;
    await setWahaSessionPresence("restaurant-session", presence);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("http://waha.test/api/restaurant-session/presence");
    expect(options.method).toBe("POST");
    expect(JSON.parse(options.body)).toEqual({ presence });
});
test("a malformed WAHA lookup result is not an invalid-number confirmation", async () => {
  process.env.WAHA_API_URL = "http://waha.test";
  process.env.WAHA_API_KEY = "test-only";
  global.fetch = jest.fn()
    .mockResolvedValueOnce(new Response('{}', { status: 200 }))
    .mockResolvedValueOnce(new Response('{"numberExists":false}', { status: 200 }));
  await expect(checkWahaPhoneExists("session", "5511999999999")).rejects.toThrow("Não foi possível verificar");
  await expect(checkWahaPhoneExists("session", "5511999999999")).resolves.toEqual({ numberExists: false, chatId: null });
});
test("cart images are bounded and converted to WAHA JPEG attachments", async () => {
  process.env.WAHA_API_URL = "http://waha.test";
  process.env.WAHA_API_KEY = "test-only";
  const png = await sharp({
    create: {
      width: 8,
      height: 8,
      channels: 4,
      background: { r: 255, g: 0, b: 0, alpha: 0.5 },
    },
  })
    .png()
    .toBuffer();
  const fetchMock = jest
    .fn()
    .mockResolvedValueOnce(new Response(new Uint8Array(png), { status: 200 }))
    .mockResolvedValueOnce(new Response('{"id":"test"}', { status: 200 }));
  global.fetch = fetchMock;
  await sendWahaImage(
    "test-session",
    "5511999991234@c.us",
    "https://storage.test/own-image.png",
    "Seu pedido",
  );
  const payload = JSON.parse(fetchMock.mock.calls[1][1].body);
  expect(payload.file).toMatchObject({
    mimetype: "image/jpeg",
    filename: "produto.jpg",
  });
  expect(
    (await sharp(Buffer.from(payload.file.data, "base64")).metadata()).format,
  ).toBe("jpeg");
  expect(payload.caption).toBe("Seu pedido");
});

test("MP4 blast sends a video with the signed URL and caption", async () => {
  process.env.WAHA_API_URL = "http://waha.test";
  process.env.WAHA_API_KEY = "test-only";
  const url = "https://storage.test/signed.mp4";
  const fetchMock = jest.fn().mockResolvedValue(new Response('{"id":"test"}', { status: 200 }));
  global.fetch = fetchMock;
  await sendWahaVideo("test-session", "5511999991234@c.us", url, "Feliz Natal!");
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toBe("http://waha.test/api/sendVideo");
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
    session: "test-session", chatId: "5511999991234@c.us", caption: "Feliz Natal!",
    file: { mimetype: "video/mp4", filename: "video.mp4", url }, convert: false,
  });
});

test("WAHA confirmation matches only a recent outgoing message with the exact text", async () => {
  process.env.WAHA_API_URL = "http://waha.test";
  process.env.WAHA_API_KEY = "test-only";
  const started = Date.now();
  const timestamp = Math.floor(started / 1000);
  const messages = [
    { id: "old", timestamp: timestamp - 120, fromMe: true, body: "Olá! 👋" },
    { id: "incoming", timestamp, fromMe: false, body: "Olá! 👋" },
    { id: "other", timestamp, fromMe: true, body: "Outra mensagem" },
    { id: "confirmed", timestamp: timestamp + 1, fromMe: true, body: "Olá! 👋" },
  ];
  global.fetch = jest.fn().mockResolvedValue(
    new Response(JSON.stringify(messages), { status: 200 })
  );
  const confirmed = await findWahaSentTextSince("session", "123@lid", "Olá! 👋", started);
  expect(confirmed?.id).toBe("confirmed");
});

test("WAHA confirmation is unknown when its recent history has no matching outgoing text", async () => {
  process.env.WAHA_API_URL = "http://waha.test";
  process.env.WAHA_API_KEY = "test-only";
  const started = Date.now();
  global.fetch = jest.fn().mockResolvedValue(
    new Response(JSON.stringify([{ id: "inbound", timestamp: Math.floor(started / 1000), fromMe: false, body: "Bem-vindo" }]), { status: 200 })
  );
  await expect(findWahaSentTextSince("session", "123@lid", "Bem-vindo", started)).resolves.toBeNull();
});

test("requests a pairing code for the correct session and phone", async () => {
  process.env.WAHA_API_URL = "http://waha.test";
  process.env.WAHA_API_KEY = "test-only";
  const fetchMock = jest.fn().mockResolvedValue(
    new Response(JSON.stringify({ code: "ABCD-EFGH" }), { status: 200 })
  );
  global.fetch = fetchMock;
  await expect(requestWahaPairingCode("imenu-test", "5511999991234")).resolves.toBe("ABCD-EFGH");
  expect(fetchMock).toHaveBeenCalledWith(
    "http://waha.test/api/imenu-test/auth/request-code",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ phoneNumber: "5511999991234" }),
    })
  );
});

test("rejects pairing-code responses without a valid code", async () => {
  process.env.WAHA_API_URL = "http://waha.test";
  process.env.WAHA_API_KEY = "test-only";
  global.fetch = jest.fn().mockResolvedValue(new Response("{}", { status: 200 }));
  await expect(requestWahaPairingCode("imenu-test", "5511999991234")).rejects.toThrow(
    "WAHA não retornou um código de conexão válido."
  );
});

test.each([
  ["imenu-support", false],
  ["imenu-blast", false],
  ["restaurant-test-session", true],
])("WAHA link previews for %s are %s", async (sessionName, linkPreview) => {
  process.env.WAHA_API_URL = "http://waha.test";
  process.env.WAHA_API_KEY = "test-only";
  const { sendWahaText } = await import("./wahaClient");
  const fetchMock = jest.fn().mockResolvedValue(new Response('{"id":"test"}', { status: 200 }));
  global.fetch = fetchMock;
  const text = "Abra o Cardápio: https://imenuapp.com.br/painel/cardapio";
  await sendWahaText(sessionName, "5500000000123@c.us", text);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
    session: sessionName,
    chatId: "5500000000123@c.us",
    text,
    linkPreview,
  });
});

test("blocked WAHA recipient never receives text, list or image", async () => {
  const { sendWahaText, sendWahaList } = await import("./wahaClient");
  (isSupportContactExcluded as jest.Mock).mockResolvedValue(true);
  const calls = jest.fn();
  global.fetch = calls;
  await expect(sendWahaText("imenu-support", "5511988576886@c.us", "Teste")).rejects.toThrow("excluído");
  await expect(sendWahaList("imenu-support", "5511988576886@c.us", [{ title: "Opção", rowId: "one" }])).rejects.toThrow("excluído");
  await expect(sendWahaImage("imenu-blast", "99389989204047@lid", "https://storage.test/blocked.png", "Teste")).rejects.toThrow("excluído");
  expect(calls).not.toHaveBeenCalled();
});

test("loop activity can include non-text messages without changing default history or counting current input twice", async () => {
  process.env.WAHA_API_URL = "http://waha.test";
  process.env.WAHA_API_KEY = "test-only";
  const timestamp = Math.floor(Date.now() / 1000);
  const messages = [
    { id: "current", timestamp, fromMe: false, body: "Oi" },
    { id: "media", timestamp: timestamp - 1, fromMe: true, hasMedia: true },
    { id: "text", timestamp: timestamp - 2, fromMe: false, body: " Olá " },
  ];
  global.fetch = jest.fn().mockImplementation(async () => new Response(JSON.stringify(messages), { status: 200 }));
  expect(await getWahaRecentTextHistory("session", "123@lid", "current", 30, 3000))
    .toEqual([expect.objectContaining({ id: "text", body: "Olá" })]);
  expect(await getWahaRecentTextHistory("session", "123@lid", "current", 30, 3000, true))
    .toEqual([expect.objectContaining({ id: "text", body: "Olá" }), expect.objectContaining({ id: "media", body: "" })]);
});

test("integrated menus can suppress the redundant footer without changing the default", async () => {
  process.env.WAHA_API_URL = "http://waha.test";
  process.env.WAHA_API_KEY = "test-only";
  const { sendWahaList } = await import("./wahaClient");
  const fetchMock = jest.fn().mockImplementation(async () => new Response('{"id":"test"}', { status: 200 }));
  global.fetch = fetchMock;
  const rows = [{ title: "Ver cardápio", rowId: "menu_link" }];
  await sendWahaList("session", "5500000000123@c.us", rows, { description: "Olá!", footer: "" });
  await sendWahaList("session", "5500000000123@c.us", rows);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).message).toMatchObject({ description: "Olá!", footer: "" });
  expect(JSON.parse(fetchMock.mock.calls[1][1].body).message.footer).toBe("Toque em uma opção abaixo");
});

test.each([true, false])("a list retry permits a poll only when the initial rejection was also 473 (%s)", async initialRejected => {
  process.env.WAHA_API_URL = "http://waha.test";
  process.env.WAHA_API_KEY = "test-only";
  let attempts = 0;
  global.fetch = jest.fn().mockImplementation(async (url: string) => {
    if (url.includes("/lids/")) return new Response(JSON.stringify({ pn: "123@c.us" }), { status: 200 });
    attempts++;
    const body = attempts === 1 && !initialRejected ? { exception: { message: "unknown failure" } }
      : { exception: { message: "2 UNKNOWN: server returned error 473", details: "server returned error 473" } };
    return new Response(JSON.stringify(body), { status: 500 });
  });
  const error = await sendWahaList("session", "123@lid", [{ title: "Menu", rowId: "menu_link" }]).catch(error => error);
  expect(attempts).toBe(2);
  expect(isWahaListRejected473(error)).toBe(initialRejected);
});

test.each([true, false])("sends a single-choice poll only if the restaurant receives poll votes (%s)", async subscribed => {
  process.env.WAHA_API_URL = "http://waha.test";
  process.env.WAHA_API_KEY = "test-only";
  process.env.IMENU_PUBLIC_URL = "https://imenu.test";
  const fetchMock = jest.fn().mockResolvedValueOnce(new Response(JSON.stringify({
    name: "session", status: "WORKING", config: { webhooks: [{ url: "https://imenu.test/api/webhooks/waha",
      events: subscribed ? ["message", "poll.vote"] : ["message"] }] },
  }), { status: 200 })).mockResolvedValueOnce(new Response('{"id":"poll-id"}', { status: 201 }));
  global.fetch = fetchMock;
  const beforeSend = jest.fn(async () => { expect(fetchMock).toHaveBeenCalledTimes(1); });
  const send = sendWahaPoll("session", "123@c.us", "Como posso ajudar?", ["Cardápio", "Pagamento"], beforeSend);
  if (subscribed) {
    await expect(send).resolves.toEqual({ id: "poll-id" });
    expect(beforeSend).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[1][0]).toBe("http://waha.test/api/sendPoll");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ session: "session", chatId: "123@c.us",
      poll: { name: "Como posso ajudar?", options: ["Cardápio", "Pagamento"], multipleAnswers: false } });
  } else {
    await expect(send).rejects.toBeInstanceOf(WahaPollVotesUnavailableError);
    expect(beforeSend).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  }
});

test("keeps the ordering link in a clickable greeting before a poll on the alternate production domain", async () => {
  process.env.WAHA_API_URL = "http://waha.test";
  process.env.WAHA_API_KEY = "test-only";
  process.env.IMENU_PUBLIC_URL = "https://www.imenuapp.com.br";
  const greeting = "Peça online: https://www.imenuapp.com.br/loja";
  const fetchMock = jest.fn().mockResolvedValueOnce(new Response(JSON.stringify({
    status: "WORKING", config: { webhooks: [{ url: "https://imenuapp.com.br/api/webhooks/waha", events: ["poll.vote"] }] },
  }), { status: 200 })).mockResolvedValueOnce(new Response('{"id":"greeting-id"}', { status: 201 }))
    .mockResolvedValueOnce(new Response('{"id":"poll-id"}', { status: 201 }));
  global.fetch = fetchMock;
  await expect(sendWahaPoll("session", "123@c.us", greeting, ["Cardápio", "Pagamento"])).resolves.toEqual({ id: "poll-id" });
  expect(JSON.parse(fetchMock.mock.calls[1][1].body).text).toBe(greeting);
  expect(JSON.parse(fetchMock.mock.calls[2][1].body).poll).toEqual({ name: "Como posso ajudar?", options: ["Cardápio", "Pagamento"], multipleAnswers: false });
});

test("new restaurant sessions subscribe to poll vote events together with the existing events", async () => {
  process.env.WAHA_API_URL = "http://waha.test";
  process.env.WAHA_API_KEY = "test-only";
  process.env.WAHA_WEBHOOK_HMAC_KEY = "test-hmac";
  process.env.IMENU_PUBLIC_URL = "https://imenu.test";
  const fetchMock = jest.fn().mockResolvedValueOnce(new Response("{}", { status: 404 }))
    .mockResolvedValueOnce(new Response('{"name":"session","status":"STARTING"}', { status: 201 }));
  global.fetch = fetchMock;
  await ensureWahaSession("restaurant", "session");
  const webhook = JSON.parse(fetchMock.mock.calls[1][1].body).config.webhooks[0];
  expect(webhook.retries).toEqual({ policy: "exponential", delaySeconds: 2, attempts: 6 });
  expect(webhook.events).toEqual([
    "message", "message.any", "session.status", "poll.vote", "poll.vote.failed",
  ]);
});
