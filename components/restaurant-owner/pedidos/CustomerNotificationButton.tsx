"use client";
import { useRef, useState } from "react";
import { PanelIcon, WhatsAppButtonIcon } from "@/components/ui/PanelIcon";
import Tooltip from "@/components/ui/Tooltip";
import { useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore";
import { IA_PLUS_FEATURE_MESSAGE } from "@/lib/addons/products";
import Button from "@/components/ui/Button";
import ConfirmModal from "@/components/ui/ConfirmModal";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import { staffAuthorization } from "@/lib/auth/staffAccessClient";
import { Lock as LucideLock } from "lucide-react";

export default function CustomerNotificationButton({orderId,restaurantId,staffToken,staffPlus}:{orderId:string;restaurantId:string;staffToken?:string;staffPlus?:boolean}) {
    const [busy,setBusy]=useState(false),[confirm,setConfirm]=useState(false),[plusModal,setPlusModal]=useState(false);
    const [sent,setSent]=useState(false),[message,setMessage]=useState("");
    const ownerPlus=useRestaurantPlus(restaurantId);
    const plus=staffToken ? staffPlus ?? null : ownerPlus;
    function showPlus() { if(staffToken) setMessage(IA_PLUS_FEATURE_MESSAGE); else setPlusModal(true); }
    const inFlight=useRef(false);
    async function api(method:string,confirmed=false) {
        const authorization=await staffAuthorization(staffToken);
        const res=await fetch("/api/orders/"+orderId+"/notify-customer",{
            method,headers:{Authorization:authorization,"Content-Type":"application/json"},
            ...(method==="POST"?{body:JSON.stringify({confirmed})}:{}),cache:"no-store"});
        const data=await res.json();
        if(!res.ok) throw new Error(data.error||"Não foi possível notificar.");
        return data;
    }
    async function notify(confirmed=false) {
        if(plus===false){showPlus();return;}
        if(plus===null||inFlight.current)return;
        inFlight.current=true;setBusy(true);setMessage("");
        try {
            if(!confirmed){
                const state=await api("GET");
                if(!state.plus){showPlus();return;}
                if(state.status){setSent(true);setMessage(state.status==="sent"?"Cliente já notificado.":"Notificação já solicitada. Confira o WhatsApp.");return;}
                if(!state.recent){setConfirm(true);return;}
            }
            const result=await api("POST",confirmed);
            if(result.confirmationRequired){setConfirm(true);return;}
            setConfirm(false);setSent(true);
            setMessage(result.sent?"Cliente notificado.":"Notificação já solicitada.");
        }catch(error){setMessage(error instanceof Error?error.message:"Não foi possível notificar.");}
        finally{inFlight.current=false;setBusy(false);}
    }
    return <>
        <Tooltip text={plus===false?IA_PLUS_FEATURE_MESSAGE:""} parentClassName="w-full" showOnClick>
        <Button variant="secondary" className="w-full" disabled={busy||sent||plus===null} loading={busy} onClick={()=>void notify()}
            leftIcon={<WhatsAppButtonIcon />}
            rightIcon={plus===false?<PanelIcon icon={LucideLock} iconSize={16} aria-hidden="true"/>:undefined}>
            {sent?"Notificação solicitada":"Notificar Cliente"}
        </Button>
        </Tooltip>
        {message&&<p role="status" className="text-sm panel-type-sm text-gray-600 panel-text-secondary">{message}</p>}
        <ConfirmModal open={confirm} onClose={()=>{if(!busy)setConfirm(false);}} onConfirm={()=>void notify(true)} isLoading={busy}
            variant="primary" title="Notificar cliente?" confirmLabel="Enviar notificação"
            description="Este cliente não enviou mensagens ao WhatsApp do restaurante nos últimos 30 dias. Enviaremos um aviso de que o entregador chegou e está aguardando no local." />
        {!staffToken && <IaPlusSalesModal contextFeature="order_notifications" contextMessage="Com o iMenu Plus, avise o cliente pelo WhatsApp quando o entregador chegar." open={plusModal} onClose={()=>setPlusModal(false)} restaurantId={restaurantId}/>}
    </>;
}
