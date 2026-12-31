import { strToU8, zipSync } from "fflate/browser";
import type { FiscalTax } from "@/lib/nfce/sefaz";
import { cardAtDeliveryLabel, isCardAtDeliveryMethod, LEGACY_CARD_METHOD } from "@/lib/payments/deliveryMethods";

export type ExportOrder = {
    id: string;
    display_id: string | null;
    excel_date: number;
    status: string;
    is_delivery: string | null;
    payment_method: string | null;
    delivery_cents: number | null;
    total_cents: number | null;
    customer_name: string | null;
    customer_phone: string | null;
};

export type ExportOrderItem = {
    tax: FiscalTax | null;
    issued: boolean;
    order_id: string;
    name: string | null;
    quantity: number | null;
    price_cents: number | null;
    total_cents: number | null;
};

type Cell = string | number | null;
type Column = { title: string; width: number; format?: "date" | "currency" };
type Sheet = { name: string; columns: Column[]; rows: Cell[][] };

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const SHEET_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE_REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const STATUS_LABELS = new Map([
    ["created", "Criado"],
    ["pending_online_payment", "À Pagar"],
    ["pending_physical_payment", "Pendente (Pgt. Entrega)"],
    ["paid", "Pendente (Pago)"],
    ["preparing", "Preparando"],
    ["delivering", "Em Rota"],
    ["done", "Concluído"],
    ["canceled", "Cancelado"],
]);
const CHANNEL_LABELS = new Map([
    ["entrega", "Entrega"], ["delivery", "Entrega"], ["true", "Entrega"],
    ["retirada", "Retirada"], ["pickup", "Retirada"], ["false", "Retirada"],
    ["mesa", "Mesa"], ["balcao", "Balcão"],
]);
const PAYMENT_LABELS = new Map([
    ["pix", "Pix online"], ["pix-entrega", "Pix na entrega"], ["dinheiro", "Dinheiro"],
    ["cartao", "Cartão"], [LEGACY_CARD_METHOD, "Cartão na entrega"],
]);

function reais(cents: number | null): number | null {
    return cents === null ? null : cents / 100;
}

function paymentLabel(order: ExportOrder): string | null {
    const method = order.payment_method;
    if (isCardAtDeliveryMethod(method)) return cardAtDeliveryLabel(method, order.is_delivery);
    return method && (PAYMENT_LABELS.get(method) ?? method);
}

function xmlText(value: string): string {
    return value
        .toWellFormed()
        .slice(0, 32_767)
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/gu, "")
        .replace(/_x[\da-f]{4}_/gi, token => "_x005F_" + token.slice(1))
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/\r/g, "&#13;");
}

function worksheet({ columns, rows }: Sheet): string {
    const refs = columns.map((_, index) => String.fromCharCode(65 + index));
    const widths = columns.map(({ width }, index) =>
        `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join("");
    const data = [columns.map(column => column.title), ...rows].map((row, index) => {
        const number = index + 1;
        const cells = row.map((value, column) => {
            const ref = refs[column] + number;
            if (value === null) return "";
            if (typeof value === "string") {
                // Inline strings keep customer and item text from being interpreted as formulas.
                return `<c r="${ref}"${number === 1 ? ' s="1"' : ""} t="inlineStr"><is><t xml:space="preserve">${xmlText(value)}</t></is></c>`;
            }
            const format = columns[column].format;
            const style = format === "date" ? ' s="2"' : format === "currency" ? ' s="3"' : "";
            return `<c r="${ref}"${style}><v>${value}</v></c>`;
        }).join("");
        return `<row r="${number}">${cells}</row>`;
    }).join("");

    return XML + `<worksheet xmlns="${SHEET_NS}">
        <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
        <cols>${widths}</cols><sheetData>${data}</sheetData>
        <autoFilter ref="A1:${refs.at(-1)}${rows.length + 1}"/>
    </worksheet>`;
}

const STYLES = XML + `<styleSheet xmlns="${SHEET_NS}">
    <numFmts count="2">
        <numFmt numFmtId="164" formatCode="dd/mm/yyyy hh:mm"/>
        <numFmt numFmtId="165" formatCode="&quot;R$&quot; #,##0.00"/>
    </numFmts>
    <fonts count="2">
        <font><sz val="11"/><name val="Calibri"/></font>
        <font><b/><sz val="11"/><name val="Calibri"/></font>
    </fonts>
    <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
    <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
    <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
    <cellXfs count="4">
        <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
        <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
        <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
        <xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    </cellXfs>
    <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

export function buildOrdersWorkbook(orders: ExportOrder[], items: ExportOrderItem[] | null, includeCustomer: boolean) {
    const orderSheet: Sheet = {
        name: "Pedidos",
        columns: [
            { title: "Pedido", width: 14 },
            { title: "Data e hora (São Paulo)", width: 26, format: "date" },
            { title: "Situação", width: 25 },
            { title: "Modalidade", width: 16 },
            { title: "Pagamento", width: 25 },
            { title: "Taxa de entrega (R$)", width: 23, format: "currency" },
            { title: "Total (R$)", width: 16, format: "currency" },
            { title: "ID do pedido", width: 40 },
        ],
        rows: orders.map(order => [
            order.display_id, order.excel_date, STATUS_LABELS.get(order.status) ?? order.status,
            CHANNEL_LABELS.get(order.is_delivery?.toLowerCase() ?? "") ?? order.is_delivery,
            paymentLabel(order), reais(order.delivery_cents), reais(order.total_cents), order.id,
        ]),
    };

    if (items) {
        const summaries = new Map<string, string[]>();
        for (const item of items) {
            if (!item.name) continue;
            const summary = summaries.get(item.order_id) ?? [];
            summary.push(item.quantity === null ? item.name : `${item.quantity}x ${item.name}`);
            summaries.set(item.order_id, summary);
        }
        orderSheet.columns.splice(7, 0, { title: "Itens do pedido", width: 60 });
        orders.forEach((order, index) => orderSheet.rows[index].splice(7, 0, summaries.get(order.id)?.join("; ") ?? null));
    }

    if (includeCustomer) {
        orderSheet.columns.push({ title: "Cliente", width: 32 }, { title: "Telefone", width: 21 });
        orders.forEach((order, index) => orderSheet.rows[index].push(order.customer_name, order.customer_phone));
    }

    const sheets = [orderSheet];
    if (items) {
        const numbersById = new Map(orders.map(order => [order.id, order.display_id]));
        sheets.push({
            name: "Itens",
            columns: [
                { title: "Pedido", width: 14 },
                { title: "Item", width: 42 },
                { title: "Quantidade", width: 16 },
                { title: "Valor unitário (R$)", width: 23, format: "currency" },
                { title: "Total do item (R$)", width: 23, format: "currency" },
                { title: "ID do pedido", width: 40 },
                { title: "NCM", width: 15 },
                { title: "CFOP", width: 12 },
                { title: "CSOSN", width: 12 },
                { title: "Origem", width: 13 },
                { title: "CEST", width: 14 },
                { title: "Fonte dos códigos", width: 24 },
            ],
            rows: items.map(item => [
                numbersById.get(item.order_id) ?? null, item.name, item.quantity,
                reais(item.price_cents), reais(item.total_cents), item.order_id,
                item.tax?.ncm || null, item.tax?.cfop || null, item.tax?.csosn || null,
                item.tax?.origin || null, item.tax?.cest || null,
                item.tax && Object.values(item.tax).some(Boolean) ? (item.issued ? "NFC-e" : "Cadastro atual") : null,
            ]),
        });
    }

    const workbookSheets = sheets.map(({ name }, i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("");
    const sheetRelations = sheets.map((_, i) =>
        `<Relationship Id="rId${i + 1}" Type="${REL_NS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("");
    const sheetTypes = sheets.map((_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("");

    const files: Record<string, Uint8Array> = {
        "[Content_Types].xml": strToU8(XML + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
            <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
            <Default Extension="xml" ContentType="application/xml"/>
            <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
            <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
            ${sheetTypes}
        </Types>`),
        "_rels/.rels": strToU8(XML + `<Relationships xmlns="${PACKAGE_REL_NS}">
            <Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/>
        </Relationships>`),
        "xl/workbook.xml": strToU8(XML + `<workbook xmlns="${SHEET_NS}" xmlns:r="${REL_NS}">
            <bookViews><workbookView/></bookViews><sheets>${workbookSheets}</sheets>
        </workbook>`),
        "xl/_rels/workbook.xml.rels": strToU8(XML + `<Relationships xmlns="${PACKAGE_REL_NS}">
            ${sheetRelations}<Relationship Id="rId${sheets.length + 1}" Type="${REL_NS}/styles" Target="styles.xml"/>
        </Relationships>`),
        "xl/styles.xml": strToU8(STYLES),
    };
    sheets.forEach((sheet, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(worksheet(sheet)); });
    return zipSync(files, { level: 3 });
}
