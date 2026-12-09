"use client";

import { useState, type ComponentProps } from "react";
import AddressForm from "@/components/restaurant-owner/configuracoes/AddressForm";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import { CollapsibleContent, useCollapsible } from "@/components/ui/CollapsibleSection";
import type { AddressData } from "@/lib/types/types";

type Props = Pick<ComponentProps<typeof AddressForm>,
    "restaurantId" | "smallCityModeEnabled" | "onSmallCityModeActivated" | "onSubmit" | "isLoading"
> & {
    address: Partial<AddressData>;
    open: boolean;
    onOpenChange: (open: boolean) => void;
};

export default function RestaurantAddressCard({ address, open, onOpenChange, ...formProps }: Props) {
    const editor = useCollapsible({ open, onOpenChange });
    const [mounted, setMounted] = useState(open);
    const streetLine = [address.street, address.number].filter(Boolean).join(", ");
    const cityLine = [address.city, address.state].filter(Boolean).join(" - ");
    const summary = [streetLine, address.neighborhood, cityLine].filter(Boolean).join(" · ");

    return (
        <Card className="min-w-0 !p-3 sm:!p-4">
            <div className="flex min-w-0 items-center justify-between gap-3">
                <ConfigurationCard
                    embedded
                    className="flex-1"
                    title="Endereço do restaurante"
                    description={summary || "Este endereço é usado como origem para as regras de entrega."}
                />
                <Button
                    {...editor.triggerProps}
                    variant="secondary"
                    aria-label="Alterar endereço"
                    className={`shrink-0 ${open ? "invisible" : ""}`}
                    onClick={() => {
                        setMounted(true);
                        editor.setExpanded(true);
                    }}
                >
                    <span className="sm:hidden">Alterar</span>
                    <span className="hidden sm:inline">Alterar endereço</span>
                </Button>
            </div>
            <CollapsibleContent id={editor.contentId} expanded={open}>
                {(mounted || open) && (
                    <div className="pt-4">
                        <AddressForm
                            {...formProps}
                            embedded
                            fillContainer
                            initialData={address}
                            onDone={() => editor.setExpanded(false)}
                        />
                    </div>
                )}
            </CollapsibleContent>
        </Card>
    );
}
