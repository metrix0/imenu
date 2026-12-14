"use client";

import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";

export type TemplateVariable = {
    key: string;
    label: string;
    token: string;
    value: string;
    examples?: readonly string[];
};

export type TemplateEditorHandle = {
    insertVariable: (variable: TemplateVariable) => void;
};

const WHATSAPP_VARIABLES = [
    "NOME_DO_RESTAURANTE",
    "NOME_DO_CLIENTE",
    "NUMERO_DO_PEDIDO",
    "STATUS_DO_PEDIDO",
    "LINK_DE_ACOMPANHAMENTO",
];

function isWhatsAppVariable(variable: TemplateVariable): boolean {
    return WHATSAPP_VARIABLES.includes(variable.key);
}

function getVariableTone(variable: TemplateVariable): string {
    return isWhatsAppVariable(variable)
        ? "border-green-200 bg-green-50 text-green-700"
        : "border-brand/20 bg-brand/5 text-brand panel-accent";
}

function createVariableBadge(variable: TemplateVariable): HTMLSpanElement {
    const badge = document.createElement("span");
    badge.contentEditable = "false";
    badge.dataset.variableToken = variable.token;
    badge.dataset.variablePreview = variable.examples?.length ? `${variable.token}\n${variable.examples.join("\n")}` : variable.token;
    badge.className =
        "group relative mx-0.5 inline-grid max-w-full cursor-default gap-0.5 align-middle text-xs panel-type-xs";
    badge.style.fontWeight = "inherit";

    for (const line of variable.value.split("\n")) {
        const valueLine = document.createElement("span");
        valueLine.className = `block max-w-full whitespace-pre-wrap break-words rounded-sm border panel-control-border px-1.5 py-0.5 leading-5 ${getVariableTone(variable)}`;
        valueLine.textContent = line || "\u00A0";
        badge.append(valueLine);
    }

    return badge;
}

function appendNode(parent: HTMLElement, node: Node, bold: boolean) {
    if (!bold) {
        parent.append(node);
        return;
    }

    const strong = document.createElement("strong");
    strong.className = "font-bold panel-weight-medium";
    strong.append(node);
    parent.append(strong);
}

function appendFormattedText(
    parent: HTMLElement,
    text: string,
    initialBold: boolean
): boolean {
    let bold = initialBold;
    let buffer = "";

    const flush = () => {
        if (!buffer) return;
        appendNode(parent, document.createTextNode(buffer), bold);
        buffer = "";
    };

    for (const character of text) {
        if (character === "*") {
            flush();
            appendNode(parent, document.createTextNode("*"), true);
            bold = !bold;
            continue;
        }

        if (character === "\n") {
            flush();
            parent.append(document.createElement("br"));
            continue;
        }

        buffer += character;
    }

    flush();
    return bold;
}

function renderTemplateValue(
    editor: HTMLElement,
    value: string,
    variables: TemplateVariable[]
) {
    const variableByToken = new Map(
        variables.map((variable) => [variable.token, variable])
    );
    editor.replaceChildren();
    let bold = false;

    for (const part of value.split(/(\{\{[A-Za-z0-9_]+\}\})/g)) {
        if (!part) continue;
        const variable = variableByToken.get(part);
        if (variable) {
            appendNode(editor, createVariableBadge(variable), bold);
        } else {
            bold = appendFormattedText(editor, part, bold);
        }
    }
}

function serializeTemplateNode(node: Node): string {
    if (node.nodeType === Node.TEXT_NODE) {
        return (node.textContent || "").replace(/\u200B/g, "");
    }

    if (!(node instanceof HTMLElement)) return "";
    if (node.dataset.variableToken) return node.dataset.variableToken;
    if (node.tagName === "BR") return "\n";

    return Array.from(node.childNodes)
        .map((child) => serializeTemplateNode(child))
        .join("");
}

export const TemplateEditor = forwardRef<
    TemplateEditorHandle,
    {
        value: string;
        variables: TemplateVariable[];
        ariaLabel: string;
        onChange: (value: string) => void;
    }
>(function TemplateEditor({ value, variables, ariaLabel, onChange }, ref) {
    const editorRef = useRef<HTMLDivElement | null>(null);
    const savedRangeRef = useRef<Range | null>(null);
    const lastSerializedRef = useRef<string | null>(null);
    const lastVariableSignatureRef = useRef("");
    const tooltipRef = useRef<HTMLDivElement>(null);
    const [hoveredVariable, setHoveredVariable] = useState<HTMLElement | null>(null);
    const variableSignature = useMemo(
        () => variables.map((variable) => `${variable.token}:${variable.value}:${variable.examples?.join("\n") ?? ""}`).join("|"),
        [variables]
    );

    useLayoutEffect(() => {
        const tooltip = tooltipRef.current;
        if (!hoveredVariable || !tooltip) return;
        const anchor = hoveredVariable.getBoundingClientRect();
        const bounds = tooltip.getBoundingClientRect();
        const left = Math.max(8, Math.min(anchor.left + (anchor.width - bounds.width) / 2, window.innerWidth - bounds.width - 8));
        const above = anchor.top - bounds.height - 6;
        const top = Math.max(8, Math.min(above >= 8 ? above : anchor.bottom + 6, window.innerHeight - bounds.height - 8));
        tooltip.style.left = `${left}px`;
        tooltip.style.top = `${top}px`;
        tooltip.style.visibility = "visible";
    }, [hoveredVariable]);

    useEffect(() => {
        if (!hoveredVariable) return;
        const hide = () => setHoveredVariable(null);
        window.addEventListener("scroll", hide, true);
        window.addEventListener("resize", hide);
        return () => {
            window.removeEventListener("scroll", hide, true);
            window.removeEventListener("resize", hide);
        };
    }, [hoveredVariable]);

    const saveSelection = () => {
        const editor = editorRef.current;
        const selection = window.getSelection();
        if (!editor || !selection?.rangeCount) return;
        const range = selection.getRangeAt(0);
        if (editor.contains(range.commonAncestorContainer)) {
            savedRangeRef.current = range.cloneRange();
        }
    };

    const syncFromDom = () => {
        const editor = editorRef.current;
        if (!editor) return;
        const next = Array.from(editor.childNodes)
            .map((node) => serializeTemplateNode(node))
            .join("");
        lastSerializedRef.current = next;
        onChange(next);
        saveSelection();
    };

    useEffect(() => {
        const editor = editorRef.current;
        if (!editor) return;

        if (
            value !== lastSerializedRef.current ||
            variableSignature !== lastVariableSignatureRef.current
        ) {
            setHoveredVariable(null);
            renderTemplateValue(editor, value, variables);
            lastSerializedRef.current = value;
            lastVariableSignatureRef.current = variableSignature;
        }
    }, [value, variableSignature, variables]);

    useImperativeHandle(
        ref,
        () => ({
            insertVariable(variable: TemplateVariable) {
                const editor = editorRef.current;
                if (!editor) return;

                editor.focus();
                const selection = window.getSelection();
                let range = savedRangeRef.current?.cloneRange() || null;
                if (!range || !editor.contains(range.commonAncestorContainer)) {
                    range = document.createRange();
                    range.selectNodeContents(editor);
                    range.collapse(false);
                }

                range.deleteContents();
                const badge = createVariableBadge(variable);
                range.insertNode(badge);
                range.setStartAfter(badge);
                range.collapse(true);
                selection?.removeAllRanges();
                selection?.addRange(range);
                savedRangeRef.current = range.cloneRange();
                syncFromDom();
            },
        }),
        [onChange]
    );

    const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
        if (event.key !== "Enter") return;
        event.preventDefault();

        const editor = editorRef.current;
        const selection = window.getSelection();
        if (!editor || !selection) return;

        let range = selection.rangeCount ? selection.getRangeAt(0) : null;
        if (!range || !editor.contains(range.commonAncestorContainer)) {
            range = document.createRange();
            range.selectNodeContents(editor);
            range.collapse(false);
        }

        range.deleteContents();
        const lineBreak = document.createElement("br");
        const marker = document.createTextNode("\u200B");
        range.insertNode(lineBreak);
        lineBreak.parentNode?.insertBefore(marker, lineBreak.nextSibling);
        range.setStart(marker, 1);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
        savedRangeRef.current = range.cloneRange();
        syncFromDom();
    };

    return (
        <>
        <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            role="textbox"
            aria-label={ariaLabel}
            aria-multiline="true"
            spellCheck
            onMouseOver={(event) => {
                const badge = (event.target as Element).closest<HTMLElement>("[data-variable-preview]");
                setHoveredVariable(badge);
            }}
            onMouseLeave={() => setHoveredVariable(null)}
            onInput={syncFromDom}
            onBlur={saveSelection}
            onKeyUp={saveSelection}
            onMouseUp={saveSelection}
            onKeyDown={handleKeyDown}
            onPaste={(event) => {
                event.preventDefault();
                document.execCommand(
                    "insertText",
                    false,
                    event.clipboardData.getData("text/plain")
                );
                window.requestAnimationFrame(syncFromDom);
            }}
            className="min-h-[148px] w-full whitespace-pre-wrap break-words rounded-lg panel-radius-card border panel-control-border border-gray-300 panel-border-standard px-3 py-2.5 text-sm panel-type-sm text-gray-900 panel-text-primary outline-none transition-colors focus:border-brand focus:ring-2 focus:ring-brand/10"
        />
        {hoveredVariable && createPortal(
            <div ref={tooltipRef} role="tooltip" className="pointer-events-none fixed z-50 max-w-[calc(100vw-16px)] whitespace-pre-line break-words rounded bg-gray-900 px-2 py-1 text-xs panel-type-xs font-medium text-white shadow-sm panel-surface-shadow" style={{ visibility: "hidden" }}>
                {hoveredVariable.dataset.variablePreview}
            </div>,
            document.body
        )}
        </>
    );
});

export function VariablePicker({
    allowedVariables,
    variables,
    open,
    onSelect,
}: {
    allowedVariables?: string[];
    variables: TemplateVariable[];
    open: boolean;
    onSelect: (variable: TemplateVariable) => void;
}) {
    return (
        <div
            className={`grid transition-[grid-template-rows,opacity,transform] duration-300 ease-out ${
                open
                    ? "grid-rows-[1fr] translate-y-0 opacity-100"
                    : "pointer-events-none grid-rows-[0fr] -translate-y-1 opacity-0"
            }`}
            aria-hidden={!open}
        >
            <div className="min-h-0 overflow-hidden">
                <div className="mt-3 rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas p-3">
                    <p className="mb-2 text-xs panel-type-xs font-medium text-gray-600 panel-text-secondary">
                        Clique em uma variável para inserir na mensagem:
                    </p>
                    <div className="flex flex-wrap items-start gap-2">
                        {variables
                            .filter((variable) => (!allowedVariables || allowedVariables.includes(variable.key)))
                            .map((variable) => (
                                <button
                                    key={variable.key}
                                    type="button"
                                    onClick={() => onSelect(variable)}
                                    className={`cursor-pointer border panel-control-border px-3 py-1.5 text-left text-xs panel-type-xs transition-colors ${
                                        variable.examples?.length || variable.value.includes("\n") ? "rounded-md panel-control-radius" : "rounded-full"
                                    } ${
                                        isWhatsAppVariable(variable)
                                            ? "border-green-200 bg-green-50 text-green-700 hover:bg-green-100"
                                            : "border-brand/20 bg-brand/5 text-brand panel-accent hover:bg-brand/10"
                                    }`}
                                    title={variable.token}
                                >
                                    <span className="font-semibold panel-weight-medium">{variable.label}</span>
                                    {variable.examples?.length ? (
                                        <span className="mt-1 block whitespace-pre-line opacity-75">{variable.examples.join("\n")}</span>
                                    ) : (
                                        <span className="ml-1 whitespace-pre-line opacity-75">({variable.value})</span>
                                    )}
                                </button>
                            ))}
                    </div>
                </div>
            </div>
        </div>
    );
}
