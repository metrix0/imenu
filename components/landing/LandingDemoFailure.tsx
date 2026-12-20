import type { ReactNode } from "react";
import Button from "@/components/ui/Button";

export default function LandingDemoFailure({ message, onRetry, children }: {
    message: string;
    onRetry: () => void;
    children?: ReactNode;
}) {
    return <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-4 text-center">
        <p role="alert" className="text-sm leading-normal text-[color:var(--panel-muted)]">{message}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
            <Button type="button" variant="secondary" onClick={onRetry}>Tentar novamente</Button>
            {children}
        </div>
    </div>;
}
