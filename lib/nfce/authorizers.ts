import { fiscalState, fiscalStates, type FiscalState } from "./states";
import type { FiscalEnvironment } from "./sefaz";

// Model 65, version 4.00. Service hosts accept the A1 certificate and must stay
// independent of the consumer-facing addresses printed in the DANFE.
// References: SEFAZ web service lists, NFePHP storage/wsnfe_4.00_mod65.xml,
// storage/uri_consulta_nfce.json and ACBrNFeServicos.ini (NFCe sections).
type PublicUrls = { qr: string; lookup: string; testQr?: string; testLookup?: string };
const portals: Record<FiscalState, PublicUrls> = {
    AC: { qr: "http://www.sefaznet.ac.gov.br/nfce/qrcode", lookup: "www.sefaznet.ac.gov.br/nfce/consulta", testQr: "http://www.hml.sefaznet.ac.gov.br/nfce/qrcode" },
    AL: { qr: "http://nfce.sefaz.al.gov.br/QRCode/consultarNFCe.jsp", lookup: "www.sefaz.al.gov.br/nfce/consulta" },
    AM: { qr: "https://sistemas.sefaz.am.gov.br/nfceweb/consultarNFCe.jsp", lookup: "www.sefaz.am.gov.br/nfce/consulta", testQr: "https://sistemas.sefaz.am.gov.br/nfceweb-hom/consultarNFCe.jsp" },
    AP: { qr: "https://www.sefaz.ap.gov.br/nfce/nfcep.php", lookup: "www.sefaz.ap.gov.br/nfce/consulta", testQr: "https://www.sefaz.ap.gov.br/nfcehml/nfce.php" },
    BA: { qr: "http://nfe.sefaz.ba.gov.br/servicos/nfce/qrcode.aspx", lookup: "http://www.sefaz.ba.gov.br/nfce/consulta", testQr: "http://hnfe.sefaz.ba.gov.br/servicos/nfce/qrcode.aspx", testLookup: "http://hinternet.sefaz.ba.gov.br/nfce/consulta" },
    CE: { qr: "http://nfce.sefaz.ce.gov.br/pages/ShowNFCe.html", lookup: "www.sefaz.ce.gov.br/nfce/consulta", testQr: "http://nfceh.sefaz.ce.gov.br/pages/ShowNFCe.html" },
    DF: { qr: "http://www.fazenda.df.gov.br/nfce/qrcode", lookup: "www.fazenda.df.gov.br/nfce/consulta", testQr: "http://dec.fazenda.df.gov.br/ConsultarNFCe.aspx" },
    ES: { qr: "http://app.sefaz.es.gov.br/ConsultaNFCe/qrcode.aspx", lookup: "www.sefaz.es.gov.br/nfce/consulta", testQr: "http://homologacao.sefaz.es.gov.br/ConsultaNFCe/qrcode.aspx" },
    GO: { qr: "https://nfeweb.sefaz.go.gov.br/nfeweb/sites/nfce/danfeNFCe", lookup: "www.sefaz.go.gov.br/nfce/consulta", testQr: "https://nfewebhomolog.sefaz.go.gov.br/nfeweb/sites/nfce/danfeNFCe", testLookup: "www.nfce.go.gov.br/post/ver/214413/consulta-nfc-e-homologacao" },
    MA: { qr: "http://www.nfce.sefaz.ma.gov.br/portal/consultarNFCe.jsp", lookup: "www.sefaz.ma.gov.br/nfce/consulta", testQr: "http://www.hom.nfce.sefaz.ma.gov.br/portal/consultarNFCe.jsp" },
    MG: { qr: "https://portalsped.fazenda.mg.gov.br/portalnfce/sistema/qrcode.xhtml", lookup: "https://portalsped.fazenda.mg.gov.br/portalnfce", testLookup: "https://hportalsped.fazenda.mg.gov.br/portalnfce" },
    MS: { qr: "http://www.dfe.ms.gov.br/nfce/qrcode", lookup: "http://www.dfe.ms.gov.br/nfce/consulta" },
    MT: { qr: "http://www.sefaz.mt.gov.br/nfce/consultanfce", lookup: "http://www.sefaz.mt.gov.br/nfce/consultanfce", testQr: "http://homologacao.sefaz.mt.gov.br/nfce/consultanfce", testLookup: "http://homologacao.sefaz.mt.gov.br/nfce/consultanfce" },
    PA: { qr: "https://appnfc.sefa.pa.gov.br/portal/view/consultas/nfce/nfceForm.seam", lookup: "www.sefa.pa.gov.br/nfce/consulta", testQr: "https://appnfc.sefa.pa.gov.br/portal-homologacao/view/consultas/nfce/nfceForm.seam" },
    PB: { qr: "http://www.sefaz.pb.gov.br/nfce", lookup: "www.sefaz.pb.gov.br/nfce/consulta", testQr: "http://www.sefaz.pb.gov.br/nfcehom", testLookup: "www.sefaz.pb.gov.br/nfcehom" },
    PE: { qr: "http://nfce.sefaz.pe.gov.br/nfce/consulta", lookup: "nfce.sefaz.pe.gov.br/nfce/consulta", testQr: "http://nfcehomolog.sefaz.pe.gov.br/nfce/consulta" },
    PI: { qr: "http://www.sefaz.pi.gov.br/nfce/qrcode", lookup: "www.sefaz.pi.gov.br/nfce/consulta" },
    PR: { qr: "http://www.fazenda.pr.gov.br/nfce/qrcode", lookup: "http://www.fazenda.pr.gov.br/nfce/consulta" },
    RJ: { qr: "https://consultadfe.fazenda.rj.gov.br/consultaNFCe/QRCode", lookup: "www.fazenda.rj.gov.br/nfce/consulta" },
    RN: { qr: "http://nfce.set.rn.gov.br/consultarNFCe.aspx", lookup: "www.set.rn.gov.br/nfce/consulta", testQr: "http://hom.nfce.set.rn.gov.br/consultarNFCe.aspx" },
    RO: { qr: "http://www.nfce.sefin.ro.gov.br/consultanfce/consulta.jsp", lookup: "www.sefin.ro.gov.br/nfce/consulta" },
    RR: { qr: "https://www.sefaz.rr.gov.br/nfce/servlet/qrcode", lookup: "www.sefaz.rr.gov.br/nfce/consulta", testQr: "http://200.174.88.103:8080/nfce/servlet/qrcode" },
    RS: { qr: "https://www.sefaz.rs.gov.br/NFCE/NFCE-COM.aspx", lookup: "www.sefaz.rs.gov.br/nfce/consulta" },
    SC: { qr: "https://sat.sef.sc.gov.br/nfce/consulta", lookup: "https://sat.sef.sc.gov.br/nfce/consulta", testQr: "https://hom.sat.sef.sc.gov.br/nfce/consulta", testLookup: "https://hom.sat.sef.sc.gov.br/nfce/consulta" },
    SE: { qr: "http://www.nfce.se.gov.br/nfce/qrcode", lookup: "http://www.nfce.se.gov.br/nfce/consulta", testQr: "http://www.hom.nfe.se.gov.br/nfce/qrcode", testLookup: "http://www.hom.nfe.se.gov.br/nfce/consulta" },
    SP: { qr: "https://www.nfce.fazenda.sp.gov.br/qrcode", lookup: "https://www.nfce.fazenda.sp.gov.br/consulta", testQr: "https://homologacao.nfce.fazenda.sp.gov.br/qrcode", testLookup: "https://homologacao.nfce.fazenda.sp.gov.br/consulta" },
    TO: { qr: "http://www.sefaz.to.gov.br/nfce/qrcode", lookup: "www.sefaz.to.gov.br/nfce/consulta", testQr: "http://homologacao.sefaz.to.gov.br/nfce/qrcode", testLookup: "http://homologacao.sefaz.to.gov.br/nfce/consulta.jsf" },
};

export function publicUrls(uf: FiscalState, env: FiscalEnvironment) {
    const { qr, lookup, testQr, testLookup } = portals[uf];
    return { qrBase: env === 2 ? testQr ?? qr : qr, lookup: env === 2 ? testLookup ?? lookup : lookup };
}

export type FiscalService = "NFeAutorizacao4" | "NFeConsultaProtocolo4" | "NFeRecepcaoEvento4";
const virtualPaths = {
    NFeAutorizacao4: "NfeAutorizacao/NFeAutorizacao4.asmx",
    NFeConsultaProtocolo4: "NfeConsulta/NfeConsulta4.asmx",
    NFeRecepcaoEvento4: "recepcaoevento/recepcaoevento4.asmx",
};
const legacyPaths = {
    NFeAutorizacao4: "NfeAutorizacao4",
    NFeConsultaProtocolo4: "NfeConsulta4",
    NFeRecepcaoEvento4: "RecepcaoEvento4",
};

export function fiscalEndpoint(key: string, env: FiscalEnvironment, service: FiscalService) {
    const uf = fiscalStates[key.slice(0, 2) as keyof typeof fiscalStates];
    if (!uf || !/^\d{20}65\d{22}$/.test(key)) throw new Error("Chave de NFC-e inválida.");
    const test = env === 2;
    switch (uf) {
        case "SP": return { hostname: test ? "homologacao.nfce.fazenda.sp.gov.br" : "nfce.fazenda.sp.gov.br", path: "/ws/" + service + ".asmx" };
        case "AM": return { hostname: test ? "homnfce.sefaz.am.gov.br" : "nfce.sefaz.am.gov.br", path: "/nfce-services/services/" + legacyPaths[service] };
        case "MT": return { hostname: test ? "homologacao.sefaz.mt.gov.br" : "nfce.sefaz.mt.gov.br", path: "/nfcews/services/" + legacyPaths[service] };
        case "MS": return { hostname: test ? "hom.nfce.sefaz.ms.gov.br" : "nfce.sefaz.ms.gov.br", path: "/ws/" + service };
        case "GO": return { hostname: test ? "homolog.sefaz.go.gov.br" : "nfe.sefaz.go.gov.br", path: "/nfe/services/" + service };
        case "MG": return { hostname: test ? "hnfce.fazenda.mg.gov.br" : "nfce.fazenda.mg.gov.br", path: "/nfce/services/" + service };
        case "PR": return { hostname: test ? "homologacao.nfce.sefa.pr.gov.br" : "nfce.sefa.pr.gov.br", path: "/nfce/" + service };
        case "RS": return { hostname: test ? "nfce-homologacao.sefazrs.rs.gov.br" : "nfce.sefazrs.rs.gov.br", path: "/ws/" + virtualPaths[service] };
        default: return { hostname: test ? "nfce-homologacao.svrs.rs.gov.br" : "nfce.svrs.rs.gov.br", path: "/ws/" + virtualPaths[service] };
    }
}

// Municipal exceptions to the state offset (Observatório Nacional and TRE-AM).
const westernAmazonas = new Set(["1300060", "1300201", "1300607", "1301407", "1301506", "1301654",
    "1301803", "1301951", "1302306", "1303908", "1304062"]);

export function fiscalNow(cityCode: string, now = Date.now()) {
    const uf = fiscalState(cityCode);
    if (!uf) throw new Error("Código IBGE do município inválido.");
    const hours = cityCode === "2605459" ? 2 : uf === "AC" || westernAmazonas.has(cityCode) ? 5
        : ["AM", "RO", "RR", "MS", "MT"].includes(uf) ? 4 : 3;
    return new Date(now - hours * 3600000).toISOString().slice(0, 19) + "-0" + hours + ":00";
}
