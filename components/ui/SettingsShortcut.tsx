"use client";

import { ChevronRight } from "lucide-react";
import Button from "@/components/ui/Button";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import { PanelIcon } from "@/components/ui/PanelIcon";

type Props = {
    title: string;
    description: string;
    action: string;
    onClick: () => void;
};

export default function SettingsShortcut({ title, description, action, onClick }: Props) {
    return (
        <ConfigurationCard
            title={title}
            description={description}
            inlineContent={
                <Button
                    type="button"
                    variant="secondary"
                    className="w-full lg:w-auto"
                    onClick={onClick}
                    rightIcon={<PanelIcon icon={ChevronRight} />}
                >
                    {action}
                </Button>
            }
        />
    );
}
