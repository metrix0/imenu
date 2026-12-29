"use client";

import { useState, useRef } from "react";
import Cropper from "react-easy-crop"; // Biblioteca de Crop
import { PanelIcon } from "@/components/ui/PanelIcon";
import { faSpinner, faTimes } from "@fortawesome/free-solid-svg-icons";

import { supabase } from "@/lib/database/supabaseClient";
import { uploadBannerImage } from "@/lib/database/uploadBannerImage";
import { uploadLogoImage } from "@/lib/database/uploadLogoImage";
import { getCroppedImg } from "@/lib/utils/canvasUtils"; // Nosso helper criado
import Loader from "@/components/ui/Loader";
import Button from "@/components/ui/Button"; // Reutilizando seu botão
import Modal from "@/components/ui/Modal";
import { ZoomOut as LucideZoomOut, ZoomIn as LucideZoomIn, Check as LucideCheck, Pencil as LucidePencil, Store as LucideStore } from "lucide-react"; // Reutilizando seu modal

const coverWidth = 1920;
const coverHeight = 384;

interface StoreVisualsProps {
    restaurantId: string;
    logoUrl: string | null;
    bannerUrl: string | null;
    onUpdate: (type: "logo" | "banner", publicUrl: string, dbPath: string) => void;
    onError: (msg: string) => void;
}

export default function StoreVisuals({ 
    restaurantId, 
    logoUrl, 
    bannerUrl, 
    onUpdate, 
    onError 
}: StoreVisualsProps) {
    const [isUploading, setIsUploading] = useState(false);
    
    // --- ESTADOS DO CROPPER ---
    const [cropImage, setCropImage] = useState<string | null>(null); // A imagem em base64 sendo editada
    const [cropType, setCropType] = useState<"logo" | "banner" | null>(null);
    const [crop, setCrop] = useState({ x: 0, y: 0 });
    const [zoom, setZoom] = useState(1);
    const [croppedAreaPixels, setCroppedAreaPixels] = useState<any>(null);
    
    const bannerInputRef = useRef<HTMLInputElement>(null);
    const logoInputRef = useRef<HTMLInputElement>(null);

    // 1. O usuário seleciona o arquivo -> Lemos e abrimos o Modal
    const onSelectFile = (e: React.ChangeEvent<HTMLInputElement>, type: "logo" | "banner") => {
        if (e.target.files && e.target.files.length > 0) {
            const file = e.target.files[0];
            const reader = new FileReader();
            reader.addEventListener("load", () => {
                setCropImage(reader.result as string);
                setCropType(type);
                setZoom(1); // Reset zoom
            });
            reader.readAsDataURL(file);
        }
        // Limpa o input para permitir selecionar a mesma foto se cancelar e tentar de novo
        e.target.value = "";
    };

    const onCropComplete = (croppedArea: any, croppedAreaPixels: any) => {
        setCroppedAreaPixels(croppedAreaPixels);
    };

    // 2. O usuário confirma o corte -> Geramos o arquivo e fazemos upload
    const handleCropSave = async () => {
        if (!cropImage || !cropType || !croppedAreaPixels) return;

        setIsUploading(true);
        try {
            // Gera o arquivo cortado usando nosso helper
            const croppedFile = await getCroppedImg(
                cropImage,
                croppedAreaPixels,
                `cropped-${cropType}.jpg`
            );

            if (!croppedFile) throw new Error("Falha ao cortar imagem");

            let path = "";
            let publicUrl = "";

            if (cropType === "banner") {
                path = await uploadBannerImage(croppedFile);
                const res = supabase.storage.from("menu-banners").getPublicUrl(path);
                publicUrl = res.data.publicUrl;
            } else {
                path = await uploadLogoImage(croppedFile);
                const res = supabase.storage.from("restaurant-logos").getPublicUrl(path);
                publicUrl = res.data.publicUrl;
            }

            onUpdate(cropType, publicUrl, path);
            handleCloseCrop(); // Fecha modal
        } catch (error) {
            console.error(error);
            onError("Erro ao processar imagem.");
        } finally {
            setIsUploading(false);
        }
    };

    const handleCloseCrop = () => {
        setCropImage(null);
        setCropType(null);
        setIsUploading(false);
    };

    return (
        <div className="relative mb-8">
            
            {/* --- MODAL DE RECORTE --- */}
            <Modal height={640} open={!!cropImage} onClose={handleCloseCrop} className="max-w-2xl w-full">
                <div className="p-6">
                    <h3 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary mb-4">
                        Ajustar {cropType === "logo" ? "Logotipo" : "Capa"}
                    </h3>
                    
                    {/* Área do Cropper */}
                    <div className="relative w-full h-[400px] bg-gray-900 rounded-lg panel-radius-card overflow-hidden mb-6">
                        {cropImage && (
                            <Cropper
                                image={cropImage}
                                crop={crop}
                                zoom={zoom}
                                aspect={cropType === "logo" ? 1 : coverWidth / coverHeight}
                                onCropChange={setCrop}
                                onCropComplete={onCropComplete}
                                onZoomChange={setZoom}
                                showGrid={true}
                                cropShape={cropType === "logo" ? "round" : "rect"} // Logo redondo para preview (opcional)
                            />
                        )}
                    </div>

                    {/* Controles de Zoom */}
                    <div className="flex items-center gap-4 mb-6">
                         <PanelIcon icon={LucideZoomOut} className="text-gray-400" />
                         <input
                            type="range"
                            value={zoom}
                            min={1}
                            max={3}
                            step={0.1}
                            aria-label="Zoom da imagem"
                            onChange={(e) => setZoom(Number(e.target.value))}
                            className="w-full h-2 bg-gray-200 rounded-lg panel-radius-card appearance-none cursor-pointer accent-brand"
                        />
                        <PanelIcon icon={LucideZoomIn} className="text-gray-400" />
                    </div>

                    <div className="flex justify-between items-center">
                        <span className="text-xs panel-type-xs text-gray-500 panel-text-secondary">
                             {cropType === "logo" ? "Logos quadrados ficam melhores." : "Arraste para centralizar o banner."}
                        </span>
                        <div className="flex gap-3">
                            <Button variant="secondary" onClick={handleCloseCrop} disabled={isUploading}>
                                Cancelar
                            </Button>
                            <Button onClick={handleCropSave} loading={isUploading} leftIcon={<PanelIcon icon={LucideCheck} />}>

                                Salvar Recorte
                            </Button>
                        </div>
                    </div>
                </div>
            </Modal>

            {/* --- UI PRINCIPAL (BANNER) --- */}
            <div className="relative group">
                <div 
                    className="relative h-40 rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-gray-100 panel-bg-soft sm:h-48"
                >
                    <input 
                        type="file" 
                        ref={bannerInputRef} 
                        className="hidden" 
                        accept="image/*" 
                        onChange={(e) => onSelectFile(e, "banner")} 
                    />
                    
                    <img
                        src={bannerUrl || "/placeholders/banner.png"}
                        alt="Capa"
                        className="h-full w-full object-cover"
                    />

                    {/* Overlay Banner */}
                    <Button type="button" variant="secondary" className="absolute bottom-3 right-3 gap-2 !bg-white" onClick={() => bannerInputRef.current?.click()} leftIcon={<PanelIcon icon={LucidePencil} />}>
                         Alterar capa
                    </Button>
                </div>
                
                {/* Dica de Resolução Banner */}
                <div className="absolute top-3 right-3 rounded bg-black/60 px-2 py-1 text-xs panel-type-xs text-white pointer-events-none">
                    Recomendado: {coverWidth} × {coverHeight} px
                </div>
            </div>

            {/* --- UI PRINCIPAL (LOGO) --- */}
            <div className="relative">
                <div
                    className="absolute -top-10 left-4 flex h-20 w-20 items-center justify-center rounded-full border-4 border-white bg-white"
                >
                    <input 
                        type="file" 
                        ref={logoInputRef} 
                        className="hidden" 
                        accept="image/*" 
                        onChange={(e) => onSelectFile(e, "logo")} 
                    />
                    
                    {logoUrl ? (
                        <img src={logoUrl} alt="Logo" className="w-full h-full rounded-full object-cover" />
                    ) : (
                        <PanelIcon icon={LucideStore} className="text-2xl panel-type-2xl text-gray-300" />
                    )}

                    {/* Overlay Logo */}
                    <button type="button" aria-label="Alterar logo" title="Alterar logo" onClick={() => logoInputRef.current?.click()} className="absolute -bottom-1 -right-1 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border panel-control-border border-gray-200 panel-border-standard bg-white text-gray-600 panel-text-secondary shadow-sm panel-surface-shadow hover:bg-gray-50"><PanelIcon icon={LucidePencil} className="text-sm panel-type-sm" /></button>
                </div>

                {/* Dica de Resolução Logo (Aparece ao lado da logo quando hover nela) */}
                <div className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 pl-28 pt-3">
                    <span className="text-xs panel-type-xs text-gray-500 panel-text-secondary">500 × 500 px</span>
                </div>
            </div>
        </div>
    );
}
