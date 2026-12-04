import { renderToStaticMarkup } from "react-dom/server";
import { BlastMessagePreview } from "./BlastAutomation";
jest.mock("./dashboard.module.css", () => ({}));

test("one dropdown shows every distinct message and the correct count", () => {
    const html = renderToStaticMarkup(<BlastMessagePreview row={{ id: "test", message: "Fallback", messages: [{ label: "A", message: "Primeira" }, { label: "B", message: "Segunda" }, { message: "Primeira" }] }} />);
    expect(html).toContain("Mensagens (2)");
    expect(html).toContain("Primeira");
    expect(html).toContain("Segunda");
    expect(html.match(/Primeira/g)).toHaveLength(1);
    expect(html).not.toContain("Fallback");
});
test("single and unavailable messages retain their original content and state", () => {
    const html = renderToStaticMarkup(<BlastMessagePreview row={{ id: "test", message: "Texto único" }} />);
    expect(html).toContain(">Mensagem</summary>");
    expect(html).not.toContain("Mensagem (1)");
    expect(html).toContain("Texto único");
    expect(renderToStaticMarkup(<BlastMessagePreview row={{ id: "manual", message: null }} />)).toContain("Definida no envio");
});
