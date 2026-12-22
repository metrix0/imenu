import { EventEmitter } from "node:events";
import { request as httpsRequest } from "node:https";
import { gunzipSync, gzipSync } from "node:zlib";
import { verify } from "node:crypto";
import forge from "node-forge";
import { SignedXml } from "xml-crypto";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import {
    authorizedXml, buildNote, certificateIdentity, controlDigit, elements, field, fiscalEnvironment,
    readCertificate, sealCertificate, sendNote, consultNote, cancelNote,
    type Issuer, type Sale,
} from "./sefaz";
import { fiscalEndpoint, fiscalNow } from "./authorizers";
import { fiscalState, fiscalStates } from "./states";
import { danfePdf } from "./danfe";
import { parseFiscalDeliveryAddress } from "./service";

jest.mock("node:https", () => ({ request: jest.fn() }));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));

const address = { street: "Rua A", number: "10", district: "Centro", city: "São Paulo", cityCode: "3550308", cep: "01001000" };
const tax = { cfop: "5102", ncm: "21069090", csosn: "102", origin: "0" };
const issuer: Issuer = { ...address, cnpj: "11222333000181", ie: "110042490114", name: "Restaurante Exemplo", series: 1, defaultTax: tax };
const sale: Sale = {
    items: [{ uuid: "item-1", name: "Arroz & feijão", quantity: 3, cents: 1500, tax }, { uuid: "item-2", name: "Sobremesa", quantity: 1, cents: 505, tax }],
    issuedAt: "2026-11-22T15:40:00-03:00", deliveryCents: 200, totalCents: 2088,
    payment: "credito-entrega", delivery: false,
};

let identity: ReturnType<typeof certificateIdentity>;
beforeAll(() => {
    const keys = forge.pki.rsa.generateKeyPair(2048);
    const cert = forge.pki.createCertificate();
    cert.publicKey = keys.publicKey;
    cert.serialNumber = "01";
    cert.validity.notBefore = new Date(Date.now() - 60_000);
    cert.validity.notAfter = new Date(Date.now() + 60_000);
    const name = [{ name: "commonName", value: "Synthetic NFC-e Test" }];
    cert.setSubject(name);
    cert.setIssuer(name);
    cert.sign(keys.privateKey, forge.md.sha256.create());
    const pfx = forge.pkcs12.toPkcs12Asn1(keys.privateKey, cert, "test-password", { algorithm: "3des" });
    identity = certificateIdentity(Buffer.from(forge.asn1.toDer(pfx).getBytes(), "binary"), "test-password");
});

test("signs the exact NFC-e payload and preserves it in the compressed authorized XML", () => {
    const note = buildNote(issuer, sale, identity, 2, 28);
    expect(note.key).toMatch(/^35261111222333000181650010000000281\d{9}$/);
    expect(+note.key.slice(-1)).toBe(controlDigit(note.key.slice(0, -1)));
    const doc = new DOMParser().parseFromString(note.xml, "text/xml");
    const signature = doc.getElementsByTagName("Signature").item(0)!;
    const verifier = new SignedXml({ publicCert: identity.cert });
    verifier.loadSignature(new XMLSerializer().serializeToString(signature));
    expect(verifier.checkSignature(note.xml)).toBe(true);
    expect(field(elements(note.xml, "ICMSTot")[0], "vDesc")).toBe("1.17");
    expect(field(elements(note.xml, "ICMSTot")[0], "vNF")).toBe("20.88");
    expect(note.qr).toContain(note.key + "|3|2");
    expect(elements(note.xml, "dest")).toHaveLength(0);
    const authorized = authorizedXml(note.xml, "<protNFe><infProt><nProt>123456</nProt></infProt></protNFe>");
    expect(gunzipSync(gzipSync(authorized)).toString()).toBe(authorized);
    expect(danfePdf(authorized).subarray(0, 8).toString()).toBe("%PDF-1.4");
});

test("routes signed invoices by IBGE prefix for every UF and both environments", () => {
    expect(Object.keys(fiscalStates)).toHaveLength(27);
    for (const [code, uf] of Object.entries(fiscalStates)) {
        const local = { ...issuer, cityCode: code + "12345" };
        for (const env of [1, 2] as const) {
            const note = buildNote(local, sale, identity, env, 1);
            expect(note.key.slice(0, 2)).toBe(code);
            expect(field(elements(note.xml, "ide")[0], "cUF")).toBe(code);
            expect(field(elements(note.xml, "enderEmit")[0], "UF")).toBe(uf);
            expect(note.qr).toContain("?p=" + note.key + "|3|" + env);
            expect(field(elements(note.xml, "infNFeSupl")[0], "urlChave")).toBeTruthy();
            for (const service of ["NFeAutorizacao4", "NFeConsultaProtocolo4", "NFeRecepcaoEvento4"] as const) {
                const endpoint = fiscalEndpoint(note.key, env, service);
                expect(endpoint.hostname).toMatch(/\.gov\.br$/);
                expect(endpoint.hostname).not.toBe(fiscalEndpoint(note.key, env === 1 ? 2 : 1, service).hostname);
                expect(endpoint.path).toMatch(/^\//);
            }
        }
    }
});

test("uses the issuer UF in delivery XML and rejects mismatched addresses before signing", () => {
    const local = { ...issuer, city: "Belo Horizonte", cityCode: "3106200", ie: "1234567890123" };
    const recipientAddress = parseFiscalDeliveryAddress("Rua A, 10, Centro, Belo Horizonte - MG, 30130000, Brasil", local)!;
    const delivery = { ...sale, delivery: true, recipientAddress, recipientName: "Cliente", recipientCpf: "52998224725" };
    const note = buildNote(local, delivery, identity, 2, 7);
    expect(note.qr).toMatch(/^https:\/\/portalsped\.fazenda\.mg\.gov\.br\//);
    expect(elements(note.xml, "UF").map(node => node.textContent)).toEqual(["MG", "MG", "MG"]);
    expect(fiscalEndpoint(note.key, 2, "NFeAutorizacao4")).toEqual({
        hostname: "hnfce.fazenda.mg.gov.br", path: "/nfce/services/NFeAutorizacao4",
    });
    expect(() => buildNote(local, { ...delivery, recipientAddress: address }, identity, 1, 8)).toThrow("UF");
    expect(() => buildNote({ ...issuer, cityCode: "9900000" }, sale, identity, 1, 9)).toThrow("IBGE");
    expect(fiscalState("3500")).toBeUndefined();
    expect(() => fiscalEndpoint("99" + note.key.slice(2), 1, "NFeAutorizacao4")).toThrow("inválida");
});

test("uses local calendar dates at month boundaries", () => {
    const time = Date.parse("2026-12-01T03:15:00Z");
    expect(fiscalNow("3550308", time)).toBe("2026-12-01T00:15:00-03:00");
    expect(fiscalNow("1302603", time)).toBe("2026-11-30T23:15:00-04:00");
    expect(fiscalNow("1304062", time)).toBe("2026-11-30T22:15:00-05:00");
    expect(fiscalNow("2605459", time)).toBe("2026-12-01T01:15:00-02:00");
});

test("adds the signed QR parameters for offline NFC-e", () => {
    const note = buildNote(issuer, sale, identity, 2, 29, true);
    expect(field(elements(note.xml, "ide")[0], "tpEmis")).toBe("9");
    expect(note.qr).toContain(note.key + "|3|2|22|20.88|||");
});

test("includes the buyer document in the signed payload for a delivery contingency QR code", () => {
    const delivery = { ...sale, delivery: true, recipientAddress: address, recipientName: "Consumidor Exemplo", recipientCpf: "52998224725" };
    const note = buildNote(issuer, delivery, identity, 2, 29, true);
    const payload = note.qr.split("?p=")[1].split("|");
    const signature = payload.pop()!;
    expect(payload.slice(-2)).toEqual(["2", "52998224725"]);
    expect(signature).toMatch(/^[a-zA-Z0-9+/]+=*$/);
    expect(verify("RSA-SHA1", Buffer.from(payload.join("|")), identity.cert, Buffer.from(signature, "base64"))).toBe(true);
});

test("binds the certificate to its restaurant and requires explicit fiscal environment selection", () => {
    const previous = { key: process.env.NFCE_KEY, env: process.env.NFCE_ENV };
    try {
        process.env.NFCE_KEY = "a".repeat(64);
        process.env.NFCE_ENV = "production";
        expect(fiscalEnvironment()).toBeNull();
        process.env.NFCE_ENV = "producao";
        expect(fiscalEnvironment()).toBe(1);
        process.env.NFCE_ENV = "homologacao";
        expect(fiscalEnvironment()).toBe(2);
        const sealed = sealCertificate("restaurant-a", identity.pfx, identity.password);
        expect(readCertificate("restaurant-a", sealed).cert).toBe(identity.cert);
        expect(() => readCertificate("restaurant-b", sealed)).toThrow();
    } finally {
        if (previous.key === undefined) delete process.env.NFCE_KEY;
        else process.env.NFCE_KEY = previous.key;
        if (previous.env === undefined) delete process.env.NFCE_ENV;
        else process.env.NFCE_ENV = previous.env;
    }
});

test("exercises direct authorization and key-based recovery against a simulated SEFAZ transport", async () => {
    const note = buildNote(issuer, sale, identity, 2, 30);
    let requestBody = "";
    const mockSefaz = jest.mocked(httpsRequest);
    mockSefaz.mockImplementation((options, listener) => {
        const request = new EventEmitter();
        Object.assign(request, {
            end(body: string) {
                requestBody = body;
                const response = new EventEmitter();
                Object.assign(response, { statusCode: 200, setEncoding() {} });
                (listener as (data: typeof response) => void)(response);
                const action = String((options as unknown as { path: string }).path);
                const consultation = action.includes("Consulta");
                const tag = action.includes("evento") ? "retEnvEvento" : consultation ? "retConsSitNFe" : "retEnviNFe";
                const protocol = `<protNFe versao="4.00"><infProt><chNFe>${note.key}</chNFe><nProt>135260000000001</nProt><cStat>100</cStat><xMotivo>Autorizado</xMotivo></infProt></protNFe>`;
                response.emit("data", `<${tag} xmlns="http://www.portalfiscal.inf.br/nfe"><cStat>${consultation ? 100 : 104}</cStat>${protocol}</${tag}>`);
                response.emit("end");
            },
        });
        return request as unknown as ReturnType<typeof httpsRequest>;
    });

    const authorized = await sendNote(2, identity, 30, note.xml);
    expect(authorized).toMatchObject({ code: "100", key: note.key, number: "135260000000001" });
    expect(mockSefaz).toHaveBeenLastCalledWith(expect.objectContaining({
        hostname: "homologacao.nfce.fazenda.sp.gov.br", path: "/ws/NFeAutorizacao4.asmx",
        pfx: identity.pfx, rejectUnauthorized: true,
    }), expect.any(Function));
    expect(requestBody).toContain(note.xml);

    const consulted = await consultNote(1, identity, note.key);
    expect(consulted).toMatchObject({ code: "100", key: note.key, number: authorized.number });
    expect(mockSefaz).toHaveBeenLastCalledWith(expect.objectContaining({
        hostname: "nfce.fazenda.sp.gov.br", path: "/ws/NFeConsultaProtocolo4.asmx",
    }), expect.any(Function));
    expect(requestBody).toContain(`<chNFe>${note.key}</chNFe>`);

    const rio = { ...issuer, city: "Rio de Janeiro", cityCode: "3304557", ie: "12345678" };
    const local = buildNote(rio, sale, identity, 2, 30);
    await sendNote(2, identity, 30, local.xml);
    expect(mockSefaz).toHaveBeenLastCalledWith(expect.objectContaining({
        hostname: "nfce-homologacao.svrs.rs.gov.br", path: "/ws/NfeAutorizacao/NFeAutorizacao4.asmx",
    }), expect.any(Function));
    await cancelNote(2, identity, rio, local.key, "133260000000001", sale.issuedAt, "Cancelamento do pedido de teste");
    expect(requestBody).toContain("<cOrgao>33</cOrgao>");
    expect(mockSefaz).toHaveBeenLastCalledWith(expect.objectContaining({
        hostname: "nfce-homologacao.svrs.rs.gov.br", path: "/ws/recepcaoevento/recepcaoevento4.asmx",
    }), expect.any(Function));
});

test.each([
    ["Rua A, 10 - Centro - 01002-000", false, "01002000"],
    ["Rua A, 10, Centro, Sao Paulo - SP, 01002000, Brasil · Portão", false, "01002000"],
    ["Rua A, 10 - Centro", true, "01001000"],
    ["Rua A, 10, Centro, São Paulo - SP, , Brasil", true, "01001000"],
    ["Rua A, 10 - Centro", false, ""],
])("serializes the recipient address in the signed delivery XML for %s", (savedAddress, useCityCep, expectedCep) => {
    const recipientAddress = parseFiscalDeliveryAddress(savedAddress, issuer, useCityCep);
    expect(recipientAddress).not.toBeNull();
    const delivery = { ...sale, delivery: true, recipientAddress: recipientAddress!, recipientCpf: "52998224725", recipientName: "Consumidora Exemplo" };
    const note = buildNote(issuer, delivery, identity, 2, 31);
    expect(field(elements(note.xml, "ide")[0], "indPres")).toBe("4");
    const destination = elements(note.xml, "dest");
    expect(destination).toHaveLength(1);
    expect(field(destination[0], "xLgr")).toBe("Rua A");
    expect(field(destination[0], "nro")).toBe("10");
    expect(field(destination[0], "xBairro")).toBe("Centro");
    expect(field(destination[0], "CEP")).toBe(expectedCep);
    expect(field(destination[0], "cMun")).toBe("3550308");
    expect(field(destination[0], "indIEDest")).toBe("9");
    expect(field(destination[0], "CPF")).toBe("52998224725");
    expect(field(destination[0], "xNome")).toBe("Consumidora Exemplo");
    expect(field(elements(note.xml, "transporta")[0], "CNPJ")).toBe(issuer.cnpj);
});

test("refuses to sign delivery XML without a valid buyer CPF", () => {
    const delivery = { ...sale, delivery: true, recipientAddress: address, recipientName: "Consumidor Exemplo" };
    expect(() => buildNote(issuer, delivery, identity, 2, 31)).toThrow("CPF");
    expect(() => buildNote(issuer, { ...delivery, recipientCpf: "11111111111" }, identity, 2, 31)).toThrow("CPF");
});
