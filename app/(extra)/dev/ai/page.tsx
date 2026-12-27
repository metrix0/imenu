"use client";

import { useEffect, useState } from "react";
import DevPage from "@/components/dev/DevPage";
import DevLoading from "@/components/dev/DevLoading";
import Card from "@/components/ui/Card";
import { devJson } from "@/lib/dev/client";
import { formatDateTime } from "@/lib/dev/dashboardFormat";
import catalog from "@/lib/dev/visual-reference.json";

type Manifest = { sha: string; capturedAt: string };
type Viewport = keyof typeof catalog.viewports;

const endpoint = "/api/dev/visual-reference";

export default function VisualReferencePage() {
    const [manifest, setManifest] = useState<Manifest | null>();
    const [scene, setScene] = useState(catalog.scenes[0].id);
    const [viewport, setViewport] = useState<Viewport>("desktop");
    const [capture, setCapture] = useState<{ name: string; url: string }>();
    const [error, setError] = useState("");
    const filename = `${scene}-${viewport}.png`;
    const activeScene = catalog.scenes.find(entry => entry.id === scene);
    const size = catalog.viewports[viewport];

    useEffect(() => {
        const controller = new AbortController();
        void devJson<{ manifest: Manifest | null }>(endpoint, { signal: controller.signal })
            .then(result => setManifest(result.manifest))
            .catch(error => {
                if (!controller.signal.aborted) setError(error.message);
            });
        return () => controller.abort();
    }, []);

    useEffect(() => {
        if (!manifest) return;
        const controller = new AbortController();
        let imageUrl: string | undefined;
        const params = new URLSearchParams({ sha: manifest.sha, image: filename });
        void devJson<{ image: string }>(`${endpoint}?${params}`, { signal: controller.signal })
            .then(result => {
                if (controller.signal.aborted) return;
                const bytes = Uint8Array.from(atob(result.image), byte => byte.charCodeAt(0));
                imageUrl = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
                setCapture({ name: filename, url: imageUrl });
            })
            .catch(error => {
                if (!controller.signal.aborted) setError(error.message);
            });
        return () => {
            controller.abort();
            if (imageUrl) URL.revokeObjectURL(imageUrl);
        };
    }, [manifest, filename]);

    return (
        <DevPage title="Referências visuais">
            {!error && manifest === undefined && <DevLoading />}
            {error && <p role="alert">{error}</p>}
            {manifest === null && <Card>Nenhuma captura de produção disponível.</Card>}
            {manifest && (
                <Card className="space-y-4">
                    <div className="flex flex-wrap items-end justify-between gap-4">
                        <div className="flex flex-wrap gap-4">
                            <div className="grid gap-1">
                                <label htmlFor="visual-scene">Tela</label>
                                <select id="visual-scene" className="rounded-lg border border-gray-200 px-3 py-2" value={scene} onChange={event => {
                                    if (event.target.value === scene) return;
                                    setCapture(undefined);
                                    setError("");
                                    setScene(event.target.value);
                                }}>
                                    {catalog.scenes.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
                                </select>
                            </div>
                            <div className="grid gap-1">
                                <label htmlFor="visual-size">Tamanho</label>
                                <select id="visual-size" className="rounded-lg border border-gray-200 px-3 py-2" value={viewport} onChange={event => {
                                    if (event.target.value === viewport) return;
                                    setCapture(undefined);
                                    setError("");
                                    setViewport(event.target.value as Viewport);
                                }}>
                                    <option value="desktop">Desktop · 1366 × 900</option>
                                    <option value="mobile">Celular · 390 × 844</option>
                                </select>
                            </div>
                        </div>
                        <p className="text-sm panel-text-secondary">
                            Produção · <code title={manifest.sha}>{manifest.sha.slice(0, 12)}</code> · {formatDateTime(manifest.capturedAt)}
                        </p>
                    </div>
                    {capture?.name === filename ? (
                        <div className="space-y-3">
                            <div className="flex flex-wrap gap-2">
                                <a className="rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-brand" href={capture.url} target="_blank" rel="noopener">Abrir imagem original</a>
                                <a className="rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium" href={capture.url} download={filename}>Baixar PNG</a>
                            </div>
                            {/* The authenticated API response is already a PNG at the captured size. */}
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img className="h-auto max-w-full rounded-lg border border-gray-200" src={capture.url} alt={activeScene?.label} width={size.width} height={size.height} />
                        </div>
                    ) : !error && <DevLoading />}
                </Card>
            )}
        </DevPage>
    );
}
