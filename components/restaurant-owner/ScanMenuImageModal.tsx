"use client";

import {
    type ChangeEvent,
    type ReactNode,
    type DragEvent,
    useCallback,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
} from "react";
import { usePathname } from "next/navigation";
import PanelAppearance from "@/components/ui/PanelAppearance";
import { uploadMenuImage } from "@/lib/database/uploadMenuImage";
import { clearGuestMenu, getBlockedMenuLinkProvider, guestMaxBytes, guestMenuDraft, saveGuestMenu, type GuestDraft } from "@/lib/menu/guestMenuDraft";
import Badge from "@/components/ui/Badge";
import { PanelBackButton } from "@/components/ui/ModalCloseButton";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Textarea from "@/components/ui/Textarea";
import TextButton from "@/components/ui/TextButton";
import Card from "@/components/ui/Card";
import { supabase } from "@/lib/database/supabaseClient";
import Modal from "@/components/ui/Modal";
import Dropdown from "@/components/ui/Dropdown";
import Toast from "@/components/ui/Toast";
import { getMenuLinkError } from "@/lib/menu/menuLinkErrors";
import { invalidMenuScanFileMessage, menuScanMimeTypeFromName } from "@/lib/menu/scanFileFormats";
import WarningBox from "@/components/ui/WarningBox";
import LoadingBar from "@/components/ui/LoadingBar";
import { uploadFullMenuImageAI } from "@/lib/database/uploadFullMenuImageAI";
import { getMenuItemImageUrl } from "@/lib/menu/itemImages";
import { arePizzaFlavorsCompatible, prepareScannedPizza, type ScannedPizzaOption } from "@/lib/menu/scannedPizza";
import { parsePizzaSettings } from "@/lib/pizza/pricing";
import Loader from "@/components/ui/Loader";
import { PanelIcon, iconVariants } from "@/components/ui/PanelIcon";

import { faImages } from "@fortawesome/free-solid-svg-icons";
import { Images as LucideImages, TriangleAlert as LucideTriangleAlert, Camera as LucideCamera, Link as LucideLink, Check as LucideCheck, Pencil as LucidePencil, X as LucideX } from "lucide-react";

type ScannedItem = {
    name: string;
    description: string | null;
    price_cents: number | null;
    image_path: string | null;
    category_name?: string;
    preview_photo?: string;
    product_photo?: true;
    category_id?: string | null;
    is_pizza_flavor?: boolean;
    pizza_sizes?: ScannedPizzaOption[];
    pizza_crusts?: ScannedPizzaOption[];
    [key: string]: any;
};

type ScannedResult = {
    items: ScannedItem[];
    single_product_photo?: true;
    categories: { name: string }[];
    photo_job?: { token: string; indices: number[] };
};

type ScanAttempt = {
    id: string;
    restaurantId: string;
    inputType: "link" | "files";
    stage: "analysis" | "review" | "saving";
    headers?: Record<string, string>;
    photoAbort?: AbortController;
    photoPromise?: Promise<Record<number, string>>;
};

type ScanProgress =
    | { event: "viewed" }
    | { event: "saved"; itemId: string }
    | { event: "interrupted"; reason: "modal" | "page" | "retry" | "back" };

function trackScanProgress(attempt: ScanAttempt, progress: ScanProgress) {
    if (!attempt.headers) return;
    const { id, restaurantId, inputType, stage, headers } = attempt;
    void fetch("/api/scan-menu", {
        method: "PATCH",
        headers,
        keepalive: true,
        body: JSON.stringify({ attemptId: id, restaurantId, inputType, stage, ...progress }),
    }).then(response => {
        if (!response.ok) console.warn("[SCAN_MENU] Etapa não registrada:", response.status);
    }).catch(() => {});
}

type SelectedUpload = {
    id: string;
    file: File;
    previewUrl: string;
    publicUrl: string | null;
    status: "uploading" | "done" | "error";
};

type CategoryMapping = {
    mappedId: string | null;
    createNew: boolean;
};

type ExistingMenuItem = {
    id: string;
    name: string;
    description: string | null;
    price_cents: number;
    category_id: string;
};

type ScanAccess = { allowed: boolean; hasItems: boolean };

const normalizeItemName = (name: string) =>
    name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");

const MAX_MENU_FILES = 8;
const SLOW_SCAN_NOTICE_MS = 120_000;

export type ScanMenuSource = { files?: File[]; menuUrl?: string; draft?: GuestDraft };

function ReviewTextField({
    value,
    placeholder,
    label,
    editLabel,
    doneLabel,
    editing,
    disabled,
    invalid = false,
    className = "",
    onToggle,
    onChange,
}: {
    value: string;
    placeholder: string;
    label: string;
    editLabel: string;
    doneLabel: string;
    editing: boolean;
    disabled: boolean;
    invalid?: boolean;
    className?: string;
    onToggle: () => void;
    onChange: (value: string) => void;
}) {
    const text = value.trim() ? value : placeholder;
    const lastWord = text.match(/(?:^|\s)(\S{1,18})$/)?.[1] ?? "";
    const prefix = lastWord ? text.slice(0, -lastWord.length) : text;

    return (
        <div className={`relative w-fit max-w-full pr-7 ${className}`}>
            {/* Reserve room for the trailing action without making it consume a text column. */}
            <div className="min-h-6 whitespace-pre-wrap [overflow-wrap:anywhere] py-0.5 leading-5">
                <span aria-hidden={editing || undefined} className={editing ? "invisible" : ""}>{prefix}</span>
                <span className="relative inline-block whitespace-nowrap">
                    <span aria-hidden={editing || undefined} className={editing ? "invisible" : ""}>{lastWord || "\u200b"}</span>
                    <TextButton
                        iconOnly
                        className="!absolute left-full top-1/2 z-10 ml-1 !size-6 -translate-y-1/2"
                        aria-label={editing ? doneLabel : editLabel}
                        title={editing ? doneLabel : editLabel}
                        disabled={disabled || (editing && invalid)}
                        onClick={onToggle}
                        leftIcon={<PanelIcon icon={editing ? LucideCheck : LucidePencil} />}
                    />
                </span>
            </div>
            {editing && (
                <Textarea
                    aria-label={label}
                    aria-invalid={invalid || undefined}
                    placeholder={placeholder}
                    value={value}
                    disabled={disabled}
                    autoFocus
                    rows={1}
                    onChange={event => onChange(event.target.value)}
                    className="absolute -left-1 -top-0.5 h-[calc(100%+4px)] w-[calc(100%-1.75rem+8px)] resize-none overflow-hidden rounded-lg border border-[#e2e5e9] bg-transparent px-[3px] py-[3px] [font:inherit] leading-5 [overflow-wrap:anywhere] outline-none focus-visible:!border-[#d93d00] focus-visible:!outline-none aria-[invalid=true]:!border-red-600"
                />
            )}
        </div>
    );
}

export default function ScanMenuModal({
    open,
    onClose,
    restaurantId,
    existingCategories,
    onRefresh,
    initialSource,
    onReviewChange,
}: {
    open: boolean;
    onClose: () => void;
    restaurantId: string;
    existingCategories: { id: string; name: string; position: number }[];
    onRefresh: () => void;
    initialSource?: ScanMenuSource;
    onReviewChange?: (ready: boolean) => void;
}) {
    return (
        <ScanModal
            onRefresh={onRefresh}
            open={open}
            onClose={onClose}
            restaurantId={restaurantId}
            existingCategories={existingCategories}
            initialSource={initialSource}
            onReviewChange={onReviewChange}
        />
    );
}

export function GuestMenuScanner({ children }: { children: ReactNode }) {
    return (
        <PanelAppearance>
            <ScanModal open guestSignup={children} restaurantId="" existingCategories={[]} onClose={() => {}} onRefresh={() => {}} />
        </PanelAppearance>
    );
}

function ScanModal({
    guestSignup,
    open,
    onClose,
    restaurantId,
    existingCategories,
    onRefresh,
    initialSource,
    onReviewChange,
}: {
    open: boolean;
    onClose: () => void;
    restaurantId: string;
    existingCategories: { id: string; name: string; position: number }[];
    onRefresh: () => void;
    initialSource?: ScanMenuSource;
    onReviewChange?: (ready: boolean) => void;
    guestSignup?: ReactNode;
}) {
    const guest = guestSignup !== undefined;
    const retainReview = Boolean(onReviewChange);
    const pathname = usePathname();
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const previewUrlsRef = useRef<Set<string>>(new Set());
    const scanAttempt = useRef<ScanAttempt | null>(null);
    const initialSourceStarted = useRef(false);
    const [readingDraft, setReadingDraft] = useState(Boolean(initialSource?.draft));

    const [uploads, setUploads] = useState<SelectedUpload[]>([]);
    const [menuUrl, setMenuUrl] = useState("");
    const [linkError, setLinkError] = useState<{ url: string; title: string; message: string } | null>(null);
    const [showLinkField, setShowLinkField] = useState(false);
    const [showFileWarning, setShowFileWarning] = useState(false);
    const linkWarningId = useId();
    const blockedLinkProvider = showLinkField ? getBlockedMenuLinkProvider(menuUrl) : null;
    const showLinkError = Boolean(linkError && linkError.url === menuUrl.trim() && !blockedLinkProvider);
    const [toast, setToast] = useState<{
        message: string;
        type: "success" | "error";
        duration?: number;
    } | null>(null);
    const dismissToast = useCallback(() => {
        setToast((current) => current === toast ? null : current);
    }, [toast]);
    const [isScanning, setIsScanning] = useState(false);
    const [showSlowScanNotice, setShowSlowScanNotice] = useState(false);
    const [scanDurationSeconds, setScanDurationSeconds] = useState(40);
    const [isSaving, setIsSaving] = useState(false);
    const [scanResult, setScanResult] = useState<ScannedResult | null>(null);
    const [photoPaths, setPhotoPaths] = useState<Record<number, string>>({});
    const [pendingPhotoIndices, setPendingPhotoIndices] = useState<Set<number>>(new Set());
    const [access, setAccess] = useState<ScanAccess | null>(null);
    const [accessError, setAccessError] = useState("");
    const [existingItems, setExistingItems] = useState<ExistingMenuItem[]>([]);
    const [itemActions, setItemActions] = useState<Record<number, "add" | "skip">>({});
    const [itemEdits, setItemEdits] = useState<Record<number, { name?: string; description?: string; price?: string }>>({});
    const [editingField, setEditingField] = useState<{ index: number; field: "name" | "description" } | null>(null);
    const [isDraggingImage, setIsDraggingImage] = useState(false);
    const [categoryMap, setCategoryMap] = useState<
        Record<string, CategoryMapping>
    >({});

    useEffect(() => {
        return () => {
            previewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
            previewUrlsRef.current.clear();
        };
    }, []);

    const interruptScan = useCallback((reason: "modal" | "page" | "retry" | "back") => {
        const attempt = scanAttempt.current;
        if (!attempt) return;
        scanAttempt.current = null;
        attempt.photoAbort?.abort();
        trackScanProgress(attempt, { event: "interrupted", reason });
    }, []);

    useEffect(() => {
        function handlePageHide() {
            if (!scanAttempt.current) return;
            interruptScan("page");
            setScanResult(null);
            onReviewChange?.(false);
            setIsScanning(false);
        }

        window.addEventListener("pagehide", handlePageHide);
        const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
            const headers = scanAttempt.current?.headers;
            if (headers && session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
        });
        return () => {
            subscription.unsubscribe();
            window.removeEventListener("pagehide", handlePageHide);
            interruptScan("page");
        };
    }, [interruptScan, restaurantId]);

    useEffect(() => {
        if (open || (retainReview && scanResult && !isSaving)) return;
        interruptScan("modal");
        setIsScanning(false);
    }, [open, interruptScan, retainReview, scanResult, isSaving]);

    useEffect(() => {
        if (!open || !isScanning) return;
        const timer = window.setTimeout(() => setShowSlowScanNotice(true), SLOW_SCAN_NOTICE_MS);
        return () => window.clearTimeout(timer);
    }, [open, isScanning]);

    useEffect(() => {
        if (!open || !scanResult) return;
        const attempt = scanAttempt.current;
        function markViewed() {
            if (!attempt || scanAttempt.current !== attempt || attempt.stage !== "analysis" ||
                document.visibilityState !== "visible") return;
            attempt.stage = "review";
            trackScanProgress(attempt, { event: "viewed" });
        }

        markViewed();
        document.addEventListener("visibilitychange", markViewed);
        return () => document.removeEventListener("visibilitychange", markViewed);
    }, [open, scanResult]);

    function handleClose() {
        setShowFileWarning(false);
        if (!retainReview || !scanResult || isSaving) {
            interruptScan("modal");
            if (retainReview && scanResult) {
                setScanResult(null);
                onReviewChange?.(false);
            }
        }
        setIsScanning(false);
        onClose();
    }

    async function fetchScanAccess(): Promise<ScanAccess> {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.access_token) throw new Error("Entre na sua conta para usar o scanner.");
        const response = await fetch(`/api/scan-menu?restaurantId=${encodeURIComponent(restaurantId)}`, {
            headers: { Authorization: `Bearer ${session.access_token}` },
            cache: "no-store",
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload?.error || "Não foi possível verificar o acesso.");
        return payload as ScanAccess;
    }

    useEffect(() => {
        if (!open || guest) return;
        let active = true;
        if (!retainReview || !scanResult) {
            setScanResult(null);
            setItemActions({});
        }
        setAccess(null);
        setAccessError("");
        void fetchScanAccess().then(value => {
            if (!active) return;
            setAccess(value);
        }).catch(error => {
            if (active) setAccessError(error instanceof Error ? error.message : String(error));
        });
        return () => { active = false; };
    }, [open, restaurantId, guest]);

    async function loadExistingItems(attempt: ScanAttempt) {
        const { data, error } = await supabase.from("items")
            .select("id, name, description, price_cents, category_id")
            .eq("restaurant_id", restaurantId)
            .order("position")
            .limit(1000);
        if (error) throw error;
        if (scanAttempt.current === attempt) setExistingItems((data || []) as ExistingMenuItem[]);
    }

    function findExistingItem(item: ScannedItem, categoryName: string): ExistingMenuItem | undefined {
        const mapping = categoryMap[categoryName];
        if (mapping?.createNew) return undefined;
        const mappedId = mapping?.mappedId;
        const categoryIds = mappedId ? [mappedId] : existingCategories
            .filter(category => normalizeItemName(category.name) === normalizeItemName(categoryName))
            .map(category => category.id);
        const name = normalizeItemName(editedItem(item).name);
        return existingItems.find(existing =>
            normalizeItemName(existing.name) === name &&
            categoryIds.includes(existing.category_id)
        );
    }

    function selectedAction(item: ScannedItem, categoryName: string): "add" | "skip" {
        const index = scanResult?.items.indexOf(item) ?? -1;
        return itemActions[index] ?? (findExistingItem(item, categoryName) ? "skip" : "add");
    }

    function editedItem(item: ScannedItem): ScannedItem {
        const edit = itemEdits[scanResult?.items.indexOf(item) ?? -1];
        return {
            ...item,
            name: edit?.name === undefined ? item.name : edit.name.trim(),
            description: edit?.description === undefined ? item.description : edit.description.trim(),
        };
    }

    function reviewPrice(item: ScannedItem, index: number, prepared = prepareScannedPizza(item)): number | null {
        const edit = itemEdits[index]?.price;
        const hasSizes = prepared.complements.some(group => group.name === "Tamanho");
        if (edit !== undefined) {
            const amount = Number.parseFloat(edit.replace(",", "."));
            if (Number.isFinite(amount) && amount >= 0) return Math.round(amount * 100);
            return hasSizes ? prepared.price_cents : null;
        }
        return (Number.isSafeInteger(item.price_cents) && Number(item.price_cents) >= 0) || hasSizes
            ? prepared.price_cents : null;
    }

    function scheduleToastClear(delay = 3000) {
        window.setTimeout(() => {
            setToast((current) => current?.duration === undefined ? null : current);
        }, delay);
    }

    function showScanError(message: string) {
        setToast({ message, type: "error", duration: 10_000 });
    }

    async function handleFilesSelected(selectedFiles: FileList | File[] | null, isActive = () => true) {
        if (!selectedFiles) return;

        const selected = Array.from(selectedFiles);
        if (selected.length === 0) return;

        if (selected.some(file => {
            const mime = menuScanMimeTypeFromName(file.name);
            return !mime || (Boolean(file.type) && file.type !== "application/octet-stream" && file.type !== mime);
        })) {
            setShowFileWarning(true);
            if (fileInputRef.current) fileInputRef.current.value = "";
            return;
        }
        setShowFileWarning(false);

        const remainingSlots = MAX_MENU_FILES - uploads.length;

        if (remainingSlots <= 0 || selected.length > remainingSlots) {
            setToast({
                type: "error",
                message: `Você pode enviar no máximo ${MAX_MENU_FILES} PDFs e/ou imagens.`,
            });
            scheduleToastClear(3500);

            if (fileInputRef.current) {
                fileInputRef.current.value = "";
            }
            return;
        }

        if (guest && [...selected, ...uploads.map(upload => upload.file)].reduce((sum, file) => sum + file.size, 0) > guestMaxBytes) {
            showScanError("Envie até 8 MB no total.");
            if (fileInputRef.current) fileInputRef.current.value = "";
            return;
        }

        const newUploads: SelectedUpload[] = selected.map((selectedFile) => {
            const file = !selectedFile.type || selectedFile.type === "application/octet-stream"
                ? new File([selectedFile], selectedFile.name, { type: menuScanMimeTypeFromName(selectedFile.name), lastModified: selectedFile.lastModified })
                : selectedFile;
            const previewUrl = URL.createObjectURL(file);
            previewUrlsRef.current.add(previewUrl);

            return {
                id: crypto.randomUUID(),
                file,
                previewUrl,
                publicUrl: null,
                status: guest ? "done" : "uploading",
            };
        });

        setUploads((current) => [...current, ...newUploads]);
        if (guest) return; // File previews stay in this tab until the visitor requests a scan.

        const urls: string[] = [];
        for (const upload of newUploads) {
            if (!isActive()) return;
            try {
                const publicUrl = await uploadFullMenuImageAI(upload.file, true);
                if (!isActive()) return;
                urls.push(publicUrl);

                setUploads((current) =>
                    current.map((entry) =>
                        entry.id === upload.id
                            ? {
                                  ...entry,
                                  publicUrl,
                                  status: "done",
                              }
                            : entry
                    )
                );

                setToast({
                    type: "success",
                    message: `Imagem "${upload.file.name}" enviada com sucesso!`,
                });
            } catch (error) {
                if (!isActive()) return;
                console.error("UPLOAD ERROR", error);

                setUploads((current) =>
                    current.map((entry) =>
                        entry.id === upload.id
                            ? {
                                  ...entry,
                                  publicUrl: null,
                                  status: "error",
                              }
                            : entry
                    )
                );

                setToast({
                    type: "error",
                    message: `Erro ao enviar "${upload.file.name}".`,
                });
            } finally {
                if (isActive()) scheduleToastClear();
            }
        }
        return urls.length === newUploads.length ? urls : undefined;
    }

    function openFilePicker() {
        if (uploads.length >= MAX_MENU_FILES) {
            setToast({
                type: "error",
                message: `Você pode enviar no máximo ${MAX_MENU_FILES} PDFs e/ou imagens.`,
            });
            scheduleToastClear(3500);
            return;
        }

        fileInputRef.current?.click();
    }

    function removeUpload(id: string) {
        setUploads((current) => {
            const removed = current.find((entry) => entry.id === id);
            if (removed) {
                URL.revokeObjectURL(removed.previewUrl);
                previewUrlsRef.current.delete(removed.previewUrl);
            }

            return current.filter((entry) => entry.id !== id);
        });

        if (fileInputRef.current) {
            fileInputRef.current.value = "";
        }
    }

    function resetUploads() {
        setShowFileWarning(false);
        uploads.forEach((upload) => {
            URL.revokeObjectURL(upload.previewUrl);
            previewUrlsRef.current.delete(upload.previewUrl);
        });
        setUploads([]);

        if (fileInputRef.current) {
            fileInputRef.current.value = "";
        }
    }

    async function requestGuestScan(pastedMenuUrl?: string) {
        const body = new FormData();
        if (pastedMenuUrl) body.set("link", pastedMenuUrl.trim());
        else uploads.forEach(upload => body.append("files", upload.file));
        return fetch("/api/scan-menu", {
            method: "POST", headers: { "x-imenu-scan": "preview" }, body, signal: AbortSignal.timeout(150_000),
        });
    }

    async function runScan(urls: string[], pastedMenuUrl?: string) {
        if (isScanning || isSaving) return;
        interruptScan("retry");
        setLinkError(null);

        const attempt: ScanAttempt = {
            id: crypto.randomUUID(),
            restaurantId,
            inputType: pastedMenuUrl === undefined ? "files" : "link",
            stage: "analysis",
        };
        scanAttempt.current = attempt;
        setScanDurationSeconds(40 + Math.max(0, (guest ? uploads.length : urls.length) - 1) * 10);
        setShowSlowScanNotice(false);
        setIsScanning(true);

        try {
            let response: Response;
            if (guest) {
                response = await requestGuestScan(pastedMenuUrl);
            } else {
                const { data: { session } } = await supabase.auth.getSession();
                if (scanAttempt.current !== attempt) return;
                if (!session?.access_token) throw new Error("Entre na sua conta para usar o scanner.");
                attempt.headers = {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${session.access_token}`,
                };
                response = await fetch("/api/scan-menu", {
                    method: "POST",
                    headers: attempt.headers,
                    body: JSON.stringify({
                        restaurantId, urls, attemptId: attempt.id, menuUrl: pastedMenuUrl, deferMenuPhotos: true,
                        ...(pathname === "/restaurante/criar/cardapio" ? { extractRestaurantName: true } : {}),
                    }),
                });
            }
            const json = await response.json();
            if (scanAttempt.current !== attempt) return;

            if (!response.ok) {
                scanAttempt.current = null;
                setIsScanning(false);
                if (pastedMenuUrl !== undefined) {
                    const failure = getMenuLinkError(json?.errorCode);
                    setLinkError({
                        url: pastedMenuUrl.trim(),
                        title: failure?.title ?? "Não foi possível importar o link",
                        message: failure?.message ?? json?.error ?? "A análise do link não foi concluída. Tente novamente.",
                    });
                } else if (json?.errorCode === "invalid_files") {
                    setShowFileWarning(true);
                } else {
                    showScanError(json?.error || "O Scan com IA falhou");
                }
                return;
            }

            if (!guest) {
                setToast({ message: "Scan com IA realizado", type: "success" });
                scheduleToastClear();
            }
            await showScanResult(json as ScannedResult, attempt);
        } catch (error: unknown) {
            if (scanAttempt.current !== attempt) return;
            console.error(error);
            if (pastedMenuUrl !== undefined) {
                setLinkError({
                    url: pastedMenuUrl.trim(),
                    title: "Não foi possível concluir a análise",
                    message: "O scanner não recebeu uma resposta válida. Verifique sua conexão e tente novamente.",
                });
            } else {
                showScanError("AI scan error: " + (error instanceof Error ? error.message : String(error)));
            }
        } finally {
            if (scanAttempt.current === attempt) setIsScanning(false);
        }
    }

    // Assistant entry point: use the same upload, scan, review and save workflow.
    useEffect(() => {
        if (!open || !access?.allowed || !initialSource || initialSourceStarted.current) return;
        initialSourceStarted.current = true;
        let active = true;
        const start = async () => {
            if (initialSource.draft) {
                // The owner access check above must finish before opening the draft for review.
                const attempt: ScanAttempt = { id: crypto.randomUUID(), restaurantId, inputType: "files", stage: "review" };
                scanAttempt.current = attempt;
                await showScanResult(initialSource.draft, attempt);
                setReadingDraft(false);
            } else if (initialSource.menuUrl) {
                setMenuUrl(initialSource.menuUrl);
                setShowLinkField(true);
                if (!getBlockedMenuLinkProvider(initialSource.menuUrl)) await runScan([], initialSource.menuUrl);
            } else if (initialSource.files?.length) {
                setIsScanning(true);
                const urls = await handleFilesSelected(initialSource.files, () => active);
                if (!active) return;
                if (urls?.length) await runScan(urls);
                else setIsScanning(false);
            }
        };
        void start().catch(error => {
            if (!active) return;
            setIsScanning(false);
            showScanError(error instanceof Error ? error.message : String(error));
        });
        return () => { active = false; };
        // Start only once per Scanner invocation; ordinary modal usage is unchanged.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, access?.allowed, initialSource]);

    async function loadDeferredPhotos(job: NonNullable<ScannedResult["photo_job"]>, attempt: ScanAttempt) {
        const abort = new AbortController();
        attempt.photoAbort = abort;
        const paths: Record<number, string> = {};
        const expected = new Set(job.indices);
        function accept(line: string) {
            if (!line.trim()) return;
            const event = JSON.parse(line);
            if (!expected.has(event.index) || typeof event.image_path !== "string" || !event.image_path) return;
            paths[event.index] = event.image_path;
            if (scanAttempt.current !== attempt) return;
            setPhotoPaths(previous => ({ ...previous, [event.index]: event.image_path }));
            setPendingPhotoIndices(previous => {
                const next = new Set(previous);
                next.delete(event.index);
                return next;
            });
        }
        try {
            const response = await fetch("/api/scan-menu", {
                method: "POST",
                headers: attempt.headers,
                body: JSON.stringify({ restaurantId: attempt.restaurantId, photoJob: job.token }),
                signal: AbortSignal.any([abort.signal, AbortSignal.timeout(45_000)]),
            });
            if (!response.ok || !response.body) throw new Error("Fotos indisponíveis");
            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            try {
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    buffer += decoder.decode(value, { stream: true });
                    const lines = buffer.split("\n");
                    buffer = lines.pop() ?? "";
                    for (const line of lines) accept(line);
                }
                accept(buffer + decoder.decode());
            } finally {
                reader.releaseLock();
            }
        } catch (error) {
            if (!abort.signal.aborted) console.warn("[SCAN_MENU] Fotos do cardápio indisponíveis.", error);
        } finally {
            if (scanAttempt.current === attempt) setPendingPhotoIndices(new Set());
        }
        return paths;
    }

    async function showScanResult(aiResult: ScannedResult, attempt: ScanAttempt) {
        try {
            if (!guest) await loadExistingItems(attempt);
        } catch (error) {
            if (scanAttempt.current !== attempt) return;
            setToast({
                message: "Não foi possível comparar com os produtos existentes: " +
                    (error instanceof Error ? error.message : String(error)),
                type: "error",
            });
            return;
        }
        if (scanAttempt.current !== attempt) return;
        setItemActions({});
        setItemEdits({});
        setEditingField(null);
        setPhotoPaths({});
        setPendingPhotoIndices(new Set(aiResult.photo_job?.indices ?? []));
        setScanResult(aiResult);
        if (aiResult.photo_job?.indices.length) attempt.photoPromise = loadDeferredPhotos(aiResult.photo_job, attempt);
        onReviewChange?.(true);
        const newMap: Record<string, CategoryMapping> = Object.create(null);
        (aiResult.categories || []).forEach((category) => {
            const match = existingCategories.find(existing =>
                existing.name.trim().localeCompare(category.name.trim(), "pt-BR", { sensitivity: "base" }) === 0
            );
            newMap[category.name] = match
                ? { mappedId: match.id, createNew: false }
                : { mappedId: null, createNew: true };
        });
        setCategoryMap(newMap);
    }

    async function handleContinue() {
        if (blockedLinkProvider) return;
        if (showLinkField) {
            if (!menuUrl.trim()) {
                setToast({
                    message: "Cole o link público do seu cardápio.",
                    type: "error",
                });
                return;
            }
            await runScan([], menuUrl);
            return;
        }

        if (uploads.length === 0) {
            setToast({
                message: "Adicione ao menos 1 foto",
                type: "error",
            });
            scheduleToastClear(2500);
            return;
        }

        if (uploads.length > MAX_MENU_FILES) {
            setToast({
                message: `Você pode enviar no máximo ${MAX_MENU_FILES} PDFs e/ou imagens.`,
                type: "error",
            });
            scheduleToastClear(3500);
            return;
        }

        if (guest) return runScan([]);
        if (uploads.some((upload) => upload.status === "uploading")) {
            setToast({
                message: "Aguarde: imagens ainda estão sendo enviadas.",
                type: "error",
            });
            scheduleToastClear(2500);
            return;
        }

        const failedUploads = uploads.filter(
            (upload) => upload.status === "error" || !upload.publicUrl
        );

        if (failedUploads.length > 0) {
            setToast({
                message:
                    failedUploads.length === 1
                        ? "Uma imagem não foi enviada. Remova-a e adicione novamente."
                        : `${failedUploads.length} imagens não foram enviadas. Remova-as e adicione novamente.`,
                type: "error",
            });
            scheduleToastClear(4000);
            return;
        }

        const publicUrls = uploads.map((upload) => upload.publicUrl as string);

        if (publicUrls.length !== uploads.length) {
            setToast({
                message: "Nem todas as imagens ficaram prontas para análise.",
                type: "error",
            });
            scheduleToastClear(3500);
            return;
        }

        console.info(
            `[SCAN_MENU] Sending ${publicUrls.length} of ${uploads.length} selected files`
        );

        await runScan(publicUrls);
    }

    function prepareSignup(event: React.MouseEvent) {
        if (!scanResult) return;
        const selected = scanResult.items.flatMap((item, index) => {
            if (selectedAction(item, item.category_name ?? "") === "skip") return [];
            return [{
                ...editedItem(item), price_cents: reviewPrice(item, index), category_name: item.category_name ?? "Outros",
                is_pizza_flavor: Boolean(item.is_pizza_flavor), pizza_sizes: item.pizza_sizes ?? [], pizza_crusts: item.pizza_crusts ?? [],
            }];
        });
        if (invalidName || !selected.length) {
            event.preventDefault();
            showScanError(invalidName ? "Confira os nomes dos produtos." : "Selecione pelo menos um produto.");
            return;
        }
        try {
            saveGuestMenu(guestMenuDraft(selected));
        } catch {
            event.preventDefault();
            showScanError("Permita o armazenamento nesta aba para continuar com a prévia.");
        }
    }

    async function handleSaveAll() {
        if (guest) return;
        const attempt = scanAttempt.current;
        if (!scanResult || !attempt || isSaving || invalidName) return;
        attempt.stage = "saving";
        setIsSaving(true);

        try {
            await fetchScanAccess();

            const selectedIndices = scanResult.items.flatMap((item, index) =>
                selectedAction(item, item.category_name ?? "") === "add" ? [index] : []);
            const itemsToAdd = selectedIndices.map(index => editedItem(scanResult.items[index]));
            if (!itemsToAdd.length) {
                setToast({ message: "Nenhuma alteração selecionada.", type: "success" });
                return;
            }

            const resolvedCategoryIds = new Map<string, string>();
            for (const category of scanResult.categories.filter(category =>
                itemsToAdd.some(item => item.category_name === category.name))) {
                const mapping = categoryMap[category.name];
                if (mapping?.mappedId) {
                    resolvedCategoryIds.set(category.name, mapping.mappedId);
                    continue;
                }
                const response = await fetch("/api/categories/create", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        restaurant_id: restaurantId,
                        name: category.name,
                        position: 99,
                    }),
                });
                const json = await response.json();
                if (!response.ok || !json?.category?.id) {
                    throw new Error(json?.error || `Não foi possível criar a categoria ${category.name}.`);
                }
                resolvedCategoryIds.set(category.name, json.category.id);
            }

            // Editing and category preparation can proceed while photos arrive. Wait only
            // before creating selected products so a late crop is never silently lost.
            const completedPhotos = attempt.photoPromise && selectedIndices.some(index => pendingPhotoIndices.has(index))
                ? await attempt.photoPromise : { ...photoPaths };
            if (scanAttempt.current !== attempt) return;
            // Only confirmed items in the authenticated owner review may upload a local preview.
            if (initialSource?.draft) {
                for (const [index, item] of itemsToAdd.entries()) {
                    if (!item.preview_photo) continue;
                    const photo = await fetch(item.preview_photo).then(response => response.blob());
                    const file = new File([photo], "produto.webp", { type: "image/webp" });
                    completedPhotos[selectedIndices[index]] = await uploadMenuImage(file, restaurantId);
                }
            }
            const imported = await Promise.all(itemsToAdd.map(async (item, index) => {
                const categoryId = resolvedCategoryIds.get(item.category_name ?? "");
                if (!categoryId) throw new Error(`Categoria não encontrada para ${item.name}.`);
                const prepared = prepareScannedPizza(item);
                // Keep the detected size surcharges when the reviewed base price changes.
                const price = reviewPrice(item, selectedIndices[index], prepared);
                const response = await fetch("/api/items/create", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        restaurant_id: restaurantId,
                        category_id: categoryId,
                        name: item.name,
                        description: item.description,
                        price_cents: price ?? 0,
                        image_path: completedPhotos[selectedIndices[index]] ?? item.image_path ?? null,
                        is_available: price !== null,
                        position: index,
                    }),
                });
                const json = await response.json();
                if (!response.ok || !json?.item?.id) {
                    throw new Error(json?.error || `Não foi possível criar ${item.name}.`);
                }
                return { item, categoryId, itemId: json.item.id as string, prepared };
            }));

            const groupPlans = imported.flatMap(({ itemId, prepared }) =>
                prepared.complements.map(group => ({ itemId, ...group }))
            );
            if (groupPlans.length) {
                const { data: createdGroups, error: groupError } = await supabase
                    .from("item_subcategories")
                    .insert(groupPlans.map(group => ({
                        item_id: group.itemId,
                        name: group.name,
                        min_select: group.min_select,
                        max_select: group.max_select,
                        allow_multiple_units: false,
                        position: group.name === "Tamanho" ? 0 : 1,
                    })))
                    .select("id, item_id, name");
                if (groupError || !createdGroups || createdGroups.length !== groupPlans.length) {
                    throw new Error(groupError?.message || "Não foi possível criar tamanhos e bordas.");
                }

                const options = createdGroups.flatMap(created => {
                    const group = groupPlans.find(plan =>
                        plan.itemId === created.item_id && plan.name === created.name
                    );
                    if (!group) throw new Error("Grupo de pizza não encontrado.");
                    return group.options.map((option, position) => ({
                        item_subcategory_id: created.id,
                        name: option.name,
                        description: null,
                        price_cents: option.price_cents,
                        is_available: true,
                        position,
                    }));
                });
                if (options.length) {
                    const { error: optionError } = await supabase.from("subitems").insert(options);
                    if (optionError) throw new Error(optionError.message);
                }
            }

            const pizzaFlavors = imported.filter(row => row.item.is_pizza_flavor === true);
            const pizzaCategoryIds = [...new Set(pizzaFlavors.map(row => row.categoryId))]
                .filter(categoryId => !imported.some(row =>
                    row.categoryId === categoryId && row.item.is_pizza_flavor !== true
                ));
            let needsPizzaReview = pizzaFlavors.length >= 2 && pizzaCategoryIds.length === 0;
            if (pizzaFlavors.length >= 2 && pizzaCategoryIds.length) {
                const { data: allCategoryItems, error: itemsError } = await supabase.from("items")
                    .select("id, category_id").in("category_id", pizzaCategoryIds);
                if (itemsError) throw new Error(itemsError.message);
                const createdItemIds = new Set(imported.map(row => row.itemId));
                const safeIds = pizzaCategoryIds.filter(categoryId =>
                    !(allCategoryItems || []).some(row =>
                        row.category_id === categoryId && !createdItemIds.has(row.id)
                    )
                );
                const eligibleFlavors = pizzaFlavors.filter(row => safeIds.includes(row.categoryId));
                if (eligibleFlavors.length >= 2 &&
                    arePizzaFlavorsCompatible(eligibleFlavors.map(row => row.item))) {
                    const { data: restaurant, error: restaurantError } = await supabase
                        .from("restaurants").select("pizza_settings").eq("id", restaurantId).single();
                    if (restaurantError) throw new Error(restaurantError.message);
                    const current = parsePizzaSettings(restaurant.pizza_settings);
                    const { error: settingsError } = await supabase.from("restaurants")
                        .update({ pizza_settings: {
                            ...current,
                            enabled: true,
                            category_ids: [...new Set([...current.category_ids, ...safeIds])],
                        } })
                        .eq("id", restaurantId);
                    if (settingsError) throw new Error(settingsError.message);
                } else {
                    needsPizzaReview = true;
                }
            }

            if (scanAttempt.current !== attempt) return;
            if (initialSource?.draft) clearGuestMenu();
            const firstCreatedItem = imported[0];
            if (firstCreatedItem) trackScanProgress(attempt, { event: "saved", itemId: firstCreatedItem.itemId });
            scanAttempt.current = null;
            attempt.photoAbort?.abort();
            if (retainReview) {
                setScanResult(null);
                onReviewChange?.(false);
            }

            setToast({
                message: needsPizzaReview
                    ? "Cardápio importado. Revise os tamanhos e bordas dos sabores para ativar o Modo Pizza."
                    : "Cardápio importado com sucesso",
                type: "success",
            });
            scheduleToastClear(2500);
            onClose();
        } catch (error: unknown) {
            console.error(error);
            if (scanAttempt.current !== attempt) return;
            setToast({
                message: "Erro ao importar. Confira os itens já criados antes de tentar novamente: " +
                    (error instanceof Error ? error.message : String(error)),
                type: "error",
            });
            scheduleToastClear(6000);
        } finally {
            if (scanAttempt.current === attempt) attempt.stage = "review";
            onRefresh();
            setIsSaving(false);
        }
    }

    const aiCategories = useMemo(
        () => (scanResult?.categories || []).map((category) => category.name),
        [scanResult]
    );

    const itemsGrouped = useMemo(() => {
        const grouped: Record<string, ScannedItem[]> = Object.create(null);

        (scanResult?.items || []).forEach((item) => {
            const category = item.category_name ?? "_uncategorized";
            grouped[category] = grouped[category] || [];
            grouped[category].push(item);
        });

        return grouped;
    }, [scanResult]);

    const invalidName = (scanResult?.items ?? []).some(item => selectedAction(item, item.category_name ?? "") !== "skip" && !editedItem(item).name.trim());

    function handleMapCategory(
        categoryName: string,
        mappedId: string | null,
        createNew = false
    ) {
        setCategoryMap((current) => ({
            ...current,
            [categoryName]: { mappedId, createNew },
        }));
    }

    function openCamera() {
        if (uploads.length >= MAX_MENU_FILES) {
            setToast({
                type: "error",
                message: `Você pode enviar no máximo ${MAX_MENU_FILES} PDFs e/ou imagens.`,
            });
            scheduleToastClear(3500);
            return;
        }

        const input = document.createElement("input");
        input.type = "file";
        input.accept = "image/*";
        input.setAttribute("capture", "environment");
        input.onchange = async () => {
            await handleFilesSelected(input.files);
        };
        input.click();
    }

    function closeGuestReview() {
        interruptScan("back");
        setScanResult(null);
        setEditingField(null);
    }

    const uploadPanel = (
        <div className={guest ? "ph-no-capture flex min-h-[19rem] flex-col justify-between gap-3" : "space-y-4"}>
            <div inert={guest && isScanning}>
                {showLinkField ? (
                    <div>
                        <PanelBackButton label="Usar fotos ou PDF" className="mb-5" onBack={() => {
                            setMenuUrl("");
                            setLinkError(null);
                            setShowLinkField(false);
                        }} />
                        <Input
                            type="url"
                            label="Link público do cardápio"
                            placeholder="https://exemplo.com/cardapio"
                            value={menuUrl}
                            onChange={(event) => {
                                setMenuUrl(event.target.value);
                                setLinkError(null);
                            }}
                            maxLength={2048}
                            autoFocus
                            aria-describedby={blockedLinkProvider || showLinkError ? linkWarningId : undefined}
                        />
                        <div
                            key="link-warning"
                            aria-hidden={!blockedLinkProvider && !showLinkError}
                            className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out motion-reduce:transition-none ${
                                blockedLinkProvider || showLinkError ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                            }`}
                        >
                            <div className="min-h-0 overflow-hidden">
                                {showLinkError && linkError && (
                                    <WarningBox id={linkWarningId} role="alert" icon={LucideTriangleAlert} className="mt-3">
                                        <strong className="block">{linkError.title}</strong>
                                        <p className="mt-1">{linkError.message}</p>
                                    </WarningBox>
                                )}
                                {blockedLinkProvider && (
                                    <WarningBox id={linkWarningId} role="alert" icon={LucideTriangleAlert} className="mt-3">
                                        {blockedLinkProvider === "iFood" ? (
                                            <>
                                                <strong>O iFood bloqueia a leitura automática.</strong>{" "}
                                                Use fotos ou PDF do cardápio.
                                            </>
                                        ) : blockedLinkProvider === "Google Maps" ? (
                                            <>
                                                <strong>Esse link abre um local no Google Maps, não um cardápio.</strong>{" "}
                                                Cole o link direto do cardápio ou envie fotos ou PDF.
                                            </>
                                        ) : (
                                            <>
                                                <strong>O {blockedLinkProvider} pode bloquear a leitura automática.</strong>{" "}
                                                Baixe o cardápio como imagem ou PDF e envie por aqui!
                                            </>
                                        )}
                                    </WarningBox>
                                )}
                            </div>
                        </div>
                    </div>
                ) : (
                <div className={guest ? "space-y-3" : "space-y-4"}>
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*,.pdf"
                        multiple
                        className="hidden"
                        onChange={(event: ChangeEvent<HTMLInputElement>) => {
                            void handleFilesSelected(event.target.files);
                        }}
                    />
                    <div>
                        <div className={guest && uploads.length
                            ? "flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin] [&>div]:!h-28 [&>div>button:not(.absolute)]:!px-0 [&>div]:!w-[min(7rem,calc((100%-1rem)/3))]"
                            : "flex gap-3 overflow-x-auto pb-1"}>
                            {uploads.map((upload) => (
                                <div
                                    key={upload.id}
                                    className="relative w-28 h-28 2xl:w-36 2xl:h-36 rounded-lg panel-radius-card overflow-hidden bg-gray-100 panel-bg-soft flex-shrink-0"
                                >
                                    {upload.status === "uploading" && (
                                        <div className="absolute inset-0 bg-black/40 flex items-center justify-center z-10">
                                            <Loader />
                                        </div>
                                    )}
                                    {upload.file.type === "application/pdf" ? (
                                        <span className="flex size-full flex-col items-center justify-center gap-1 px-2 text-xs">
                                            <strong className="text-brand">PDF</strong>
                                            <span className="w-full truncate text-center">{upload.file.name}</span>
                                        </span>
                                    ) : (
                                        <img
                                            src={upload.previewUrl}
                                            className="w-full h-full object-cover"
                                            alt={upload.file.name}
                                        />
                                    )}
                                    <button
                                        type="button"
                                        aria-label={`Remover ${upload.file.name}`}
                                        onClick={() =>
                                            removeUpload(upload.id)
                                        }
                                        className="cursor-pointer absolute top-1 right-1 2xl:top-2 2xl:right-2 bg-black/50 text-white rounded-full w-6 h-6 2xl:w-8 2xl:h-8 text-xs panel-type-xs 2xl:text-sm flex items-center justify-center z-20"
                                    >
                                        ✕
                                    </button>

                                    <div className="absolute left-1 bottom-1 text-xs panel-type-xs bg-white/80 px-1 rounded 2xl:text-base z-20">
                                        {upload.status === "uploading"
                                            ? "..."
                                            : upload.status === "error"
                                              ? "ERRO"
                                              : <PanelIcon icon={LucideCheck} />}
                                    </div>
                                </div>
                            ))}

                            {uploads.length < MAX_MENU_FILES && (
                                <div
                                    onDragOver={(event: DragEvent<HTMLDivElement>) => {
                                        event.preventDefault();
                                        setIsDraggingImage(true);
                                    }}
                                    onDragLeave={(event: DragEvent<HTMLDivElement>) => {
                                        event.preventDefault();
                                        setIsDraggingImage(false);
                                    }}
                                    onDrop={(event: DragEvent<HTMLDivElement>) => {
                                        event.preventDefault();
                                        setIsDraggingImage(false);
                                        void handleFilesSelected(
                                            event.dataTransfer.files
                                        );
                                    }}
                                    className={`rounded-lg panel-radius-card border-dashed border flex items-center justify-center flex-shrink-0 transition-colors
                                        ${uploads.length === 0 ? "w-full h-36" : "w-28 h-28 2xl:w-36 2xl:h-36"}
                                        ${isDraggingImage ? "border-brand text-brand panel-accent bg-orange-50" : "border-gray-300 panel-border-standard text-gray-500 panel-text-secondary hover:border-brand hover:bg-gray-50"}`}
                                >
                                    <button
                                        type="button"
                                        onClick={openFilePicker}
                                        className="flex h-full w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-lg px-3 text-sm panel-type-sm focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-brand"
                                    >
                                        <PanelIcon icon={iconVariants(LucideImages, faImages)} className="h-6 w-6" aria-hidden="true" />
                                        {uploads.length === 0 ? (
                                            <>
                                                <span className="font-medium text-gray-900 panel-text-primary">Clique ou arraste seus arquivos aqui</span>
                                                <span className="text-xs panel-type-xs">{guest ? "Fotos ou PDF · Até 8 páginas e 8 MB" : `JPG, PNG ou PDF · Até ${MAX_MENU_FILES} arquivos`}</span>
                                            </>
                                        ) : guest ? "Adicionar" : "Adicionar arquivos"}
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                    {showFileWarning && (
                        <WarningBox role="alert" icon={LucideTriangleAlert}>
                            {invalidMenuScanFileMessage}
                        </WarningBox>
                    )}
                    <div className={guest ? "flex flex-wrap justify-center gap-2 [&>button]:grow [&>button]:!px-2" : "flex flex-wrap justify-center gap-2"}>
                        <Button variant="secondary" onClick={openCamera} leftIcon={<PanelIcon icon={LucideCamera} />}>
                            Usar câmera
                        </Button>
                        {uploads.length === 0 && (
                            <Button variant="secondary" onClick={() => setShowLinkField(true)} leftIcon={<PanelIcon icon={LucideLink} />}>
                                Importar por um link
                            </Button>
                        )}
                    </div>
                </div>
                )}

            </div>
            <div className={isScanning ? "space-y-2" : "sr-only"} aria-live="polite">
                {isScanning && showSlowScanNotice && (
                    <p className="text-xs panel-type-xs leading-tight text-gray-600 panel-text-secondary">
                        Essa análise está levando mais tempo que o normal, por favor aguarde alguns minutos
                    </p>
                )}
                {isScanning && (
                    <LoadingBar
                        key={String(isScanning)}
                        durationSeconds={scanDurationSeconds}
                        label="Analisando cardápio"
                        targetProgress={95}
                        showLabel={true}
                    />
                )}
            </div>

            <div className="flex justify-end gap-2">
                {!guest && <Button variant="secondary" onClick={handleClose}>
                    Cancelar
                </Button>}
                <Button
                    variant="primary"
                    onClick={handleContinue}
                    className={guest ? "w-full !min-h-11 !text-sm !transition-none" : undefined}
                    loading={isScanning}
                    disabled={isScanning || Boolean(blockedLinkProvider)}
                >
                    {guest ? "Escanear grátis com IA" : "Continuar"}
                </Button>
            </div>
        </div>
    );

    return (
        <>
            {guest && uploadPanel}
            <Modal
                height={scanResult ? 700 : 420}
                className={scanResult ? "!overflow-hidden" : "!max-w-lg"}
                bodyClassName={scanResult ? "flex min-h-0 flex-col !overflow-hidden" : undefined}
                open={guest ? Boolean(scanResult) : open && ((access?.allowed === true && !readingDraft) || Boolean(accessError))}
                onClose={guest ? closeGuestReview : handleClose}
                showCloseButton
            >
                <div className={`p-6 w-full max-w-3xl 2xl:max-w-4xl overflow-y-auto ${scanResult ? "min-h-0 flex-1" : ""}`}>
                    {!guest && !access && !accessError && <div className="flex min-h-40 items-center justify-center"><Loader /></div>}
                    {accessError && <div className="space-y-4">
                        <p role="alert" className="text-sm panel-type-sm text-red-700">{accessError}</p>
                        <Button variant="secondary" onClick={() => void fetchScanAccess().then(value => {
                            setAccessError("");
                            setAccess(value);
                        }).catch(error => setAccessError(error instanceof Error ? error.message : String(error)))}>Tentar novamente</Button>
                    </div>}
                    {(guest || access?.allowed) && <h2 className="mb-4 pr-10 text-xl panel-type-xl font-semibold panel-weight-medium">{scanResult ? "Cardápio scaneado" : "Scanear Cardápio"}</h2>}
                    {!guest && access?.allowed && !scanResult && uploadPanel}

                    {(guest || access?.allowed) && scanResult && (
                        <div className={guest || initialSource?.draft ? "ph-no-capture space-y-4" : "space-y-4"}>
                            {scanResult.items.some(item => findExistingItem(item, item.category_name ?? "")) && (
                                <p className="text-sm panel-type-sm panel-text-secondary">
                                    Itens já cadastrados são ignorados por padrão.
                                </p>
                            )}
                            {aiCategories.map(categoryName => {
                                const mapping = categoryMap[categoryName];
                                const items = itemsGrouped[categoryName] ?? [];
                                return (
                                    <Card key={categoryName} className="!p-0 overflow-hidden">
                                        <div className="border-b border-gray-200 panel-border-standard bg-gray-50 panel-bg-soft p-3 sm:px-4">
                                            <div className="w-full sm:max-w-xs">
                                                {guest ? <h3 className="font-semibold text-gray-900">{categoryName}</h3> : <Dropdown
                                                    label="Categoria"
                                                    value={mapping?.mappedId ?? "__create_new__"}
                                                    disabled={isSaving}
                                                    options={[
                                                        { value: "__create_new__", label: `Criar nova categoria (“${categoryName}”)` },
                                                        ...existingCategories.map(category => ({ value: category.id, label: category.name })),
                                                    ]}
                                                    onChange={event => {
                                                        const value = event.target.value;
                                                        handleMapCategory(categoryName, value === "__create_new__" ? null : value, value === "__create_new__");
                                                    }}
                                                />}
                                            </div>
                                        </div>
                                        <div className="divide-y divide-gray-200">
                                            {items.length === 0 ? (
                                                <p className="p-4 text-sm panel-type-sm panel-text-secondary">Nenhum item detectado nesta categoria.</p>
                                            ) : items.map(item => {
                                                const index = scanResult.items.indexOf(item);
                                                const action = selectedAction(item, categoryName);
                                                const edit = itemEdits[index];
                                                const current = editedItem(item);
                                                const editingName = editingField?.index === index && editingField.field === "name";
                                                const editingDescription = editingField?.index === index && editingField.field === "description";
                                                const duplicate = Boolean(findExistingItem(item, categoryName));
                                                const ignored = action === "skip";
                                                const imagePath = photoPaths[index] ?? item.image_path;
                                                const photoPending = pendingPhotoIndices.has(index) && !imagePath;
                                                const price = reviewPrice(item, index);
                                                const priceLabel = price === null ? "" : (price / 100).toFixed(2).replace(".", ",");
                                                const chooseAction = (next: "add" | "skip") =>
                                                    setItemActions(previous => ({ ...previous, [index]: next }));
                                                return (
                                                    <div key={index} className="grid grid-cols-[4rem_minmax(0,1fr)] items-start gap-x-3 p-3 text-sm panel-type-sm sm:grid-cols-[5rem_minmax(0,1fr)_8.5rem] sm:gap-x-4 sm:p-4" data-scan-review-item={index}>
                                                        <div className={`col-start-1 row-start-1 size-16 sm:row-span-2 sm:size-20 overflow-hidden rounded-lg panel-radius-card bg-gray-100 panel-bg-soft transition-opacity ${ignored ? "opacity-50" : ""}`}>
                                                            {photoPending ? (
                                                                <div className="flex size-full items-center justify-center" role="status" aria-label="Carregando foto">
                                                                    <Loader className="!size-5 !border-2" />
                                                                </div>
                                                            ) : (
                                                                <img
                                                                    src={item.preview_photo ?? (imagePath ? getMenuItemImageUrl(supabase, imagePath) : null) ?? "/placeholders/item.png"}
                                                                    loading="lazy"
                                                                    className={`size-full ${item.product_photo || scanResult.single_product_photo ? "object-contain" : "object-cover"}`}
                                                                    alt=""
                                                                />
                                                            )}
                                                        </div>
                                                        <div className="col-start-2 row-start-1 min-w-0 sm:contents">
                                                            <div className={`mb-1 flex-wrap justify-end gap-1 sm:col-start-3 sm:row-start-1 sm:mb-0 sm:flex sm:min-h-6 sm:items-start ${duplicate || item.is_pizza_flavor ? "flex" : "hidden"}`}>
                                                                {duplicate && <Badge variant="warning">Produto duplicado</Badge>}
                                                                {item.is_pizza_flavor && <Badge variant="neutral">Sabor de pizza</Badge>}
                                                            </div>
                                                            <div className="min-w-0 space-y-1 sm:col-start-2 sm:row-start-1">
                                                                <ReviewTextField
                                                                    value={edit?.name ?? item.name}
                                                                    placeholder="Sem nome"
                                                                    label="Nome"
                                                                    editLabel={`Editar nome de ${item.name}`}
                                                                    doneLabel="Concluir edição do nome"
                                                                    editing={editingName}
                                                                    disabled={isSaving}
                                                                    invalid={!current.name}
                                                                    className={`font-medium transition-opacity ${ignored && !editingName ? "opacity-60" : ""}`}
                                                                    onToggle={() => setEditingField(editingName ? null : { index, field: "name" })}
                                                                    onChange={name => setItemEdits(previous => ({ ...previous, [index]: { ...previous[index], name: name.replace(/[\r\n]+/g, " ") } }))}
                                                                />
                                                                <ReviewTextField
                                                                    value={edit?.description ?? item.description ?? ""}
                                                                    placeholder="Sem descrição"
                                                                    label="Descrição"
                                                                    editLabel={`Editar descrição de ${item.name}`}
                                                                    doneLabel="Concluir edição da descrição"
                                                                    editing={editingDescription}
                                                                    disabled={isSaving}
                                                                    className={`panel-text-secondary transition-opacity ${ignored && !editingDescription ? "opacity-60" : ""}`}
                                                                    onToggle={() => setEditingField(editingDescription ? null : { index, field: "description" })}
                                                                    onChange={description => setItemEdits(previous => ({ ...previous, [index]: { ...previous[index], description } }))}
                                                                />
                                                                {item.is_pizza_flavor && (!!item.pizza_sizes?.length || !!item.pizza_crusts?.length) && (
                                                                    <div className={`flex flex-wrap items-center gap-1 ${ignored ? "opacity-60" : ""}`}>
                                                                        {!!item.pizza_sizes?.length && (
                                                                            <Badge variant="neutral" className="max-w-full !leading-tight [overflow-wrap:anywhere]">
                                                                                Tamanhos: {item.pizza_sizes.map(size => size.name).join(", ")}
                                                                            </Badge>
                                                                        )}
                                                                        {!!item.pizza_crusts?.length && (
                                                                            <Badge variant="neutral" className="max-w-full !leading-tight [overflow-wrap:anywhere]">
                                                                                Bordas: {item.pizza_crusts.map(crust => crust.name).join(", ")}
                                                                            </Badge>
                                                                        )}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                        <div className="col-[2/-1] row-start-2 flex min-w-0 items-center justify-between gap-2 pt-2 max-[359px]:col-span-full">
                                                            <div className="w-36 min-w-0">
                                                                <Input
                                                                    aria-label={`Preço de ${item.name}`}
                                                                    icon="R$"
                                                                    inputMode="decimal"
                                                                    placeholder="Sem preço"
                                                                    value={edit?.price ?? priceLabel}
                                                                    disabled={isSaving}
                                                                    className="!min-h-9 !py-[7px]"
                                                                    onFocus={event => {
                                                                        setEditingField(null);
                                                                        event.currentTarget.select();
                                                                    }}
                                                                    onChange={event => {
                                                                        const value = event.target.value.replace(".", ",");
                                                                        if (/^\d{0,9}(,\d{0,2})?$/.test(value)) {
                                                                            setItemEdits(previous => ({ ...previous, [index]: { ...previous[index], price: value } }));
                                                                        }
                                                                    }}
                                                                    onBlur={() => {
                                                                        if (edit?.price !== undefined) {
                                                                            setItemEdits(previous => ({ ...previous, [index]: { ...previous[index], price: priceLabel } }));
                                                                        }
                                                                    }}
                                                                />
                                                            </div>
                                                            <TextButton
                                                                className={`min-h-7 shrink-0 whitespace-nowrap text-xs panel-type-xs ${ignored ? "!text-green-700 enabled:hover:!text-green-800" : ""}`}
                                                                disabled={isSaving}
                                                                onClick={() => chooseAction(ignored ? "add" : "skip")}
                                                            >
                                                                <span className="grid justify-items-end">
                                                                    <span className="invisible col-start-1 row-start-1 pl-4" aria-hidden="true">Não adicionar</span>
                                                                    <span className="col-start-1 row-start-1 inline-flex items-center gap-1">
                                                                        <PanelIcon icon={ignored ? LucideCheck : LucideX} iconSize={12} />
                                                                        {ignored ? "Adicionar" : "Não adicionar"}
                                                                    </span>
                                                                </span>
                                                            </TextButton>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </Card>
                                );
                            })}
                        </div>
                    )}

                </div>
                {guest && scanResult ? (
                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-gray-200 px-4 py-3" data-seo-signup="scanner">
                        <Button variant="secondary" onClick={closeGuestReview}>Voltar</Button>
                        <div className="grow sm:grow-0 sm:min-w-44" onClickCapture={prepareSignup}>{guestSignup}</div>
                    </div>
                ) : access?.allowed && scanResult && (
                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-gray-200 panel-border-standard px-6 py-4">
                        <span className="text-sm panel-type-sm panel-text-secondary">{scanResult.items.length} {scanResult.items.length === 1 ? "item scaneado" : "itens scaneados"}</span>
                        <div className="ml-auto flex flex-wrap justify-end gap-2">
                        <Button
                            variant="secondary"
                            onClick={() => {
                                interruptScan("back");
                                setScanResult(null);
                                onReviewChange?.(false);
                                resetUploads();
                            }}
                        >
                            Voltar
                        </Button>
                        <Button
                            variant="primary"
                            onClick={handleSaveAll}
                            loading={isSaving}
                            disabled={invalidName}
                        >
                            Adicionar itens
                        </Button>
                        </div>
                    </div>
                )}
            </Modal>

            {toast && (
                <Toast
                    eventKey={toast}
                    message={toast.message}
                    type={toast.type}
                    duration={toast.duration}
                    onClose={dismissToast}
                />
            )}
        </>
    );
}
