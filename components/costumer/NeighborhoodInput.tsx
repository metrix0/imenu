"use client";

import { useMemo } from "react";

import Combobox from "@/components/ui/Combobox";
import {
    normalizeNeighborhoodName,
    type NeighborhoodDeliveryRule,
} from "@/lib/delivery/neighborhood";

type NeighborhoodInputProps = {
    value: string;
    rules: NeighborhoodDeliveryRule[];
    onChange: (value: string) => void;
    className?: string;
    placeholder?: string;
};

export default function NeighborhoodInput({
    value,
    rules,
    onChange,
    className = "",
    placeholder = "Centro",
}: NeighborhoodInputProps) {
    const options = useMemo(() => {
        const query = normalizeNeighborhoodName(value);
        const seen = new Set<string>();

        return rules.filter((rule) => {
            const key = normalizeNeighborhoodName(rule.neighborhood);
            if (!key || seen.has(key)) return false;

            const names = [rule.neighborhood, ...(rule.aliases || [])]
                .map(normalizeNeighborhoodName)
                .filter(Boolean);
            const matches = !query || names.some((name) => name.includes(query));

            if (matches) seen.add(key);
            return matches;
        });
    }, [rules, value]);

    const normalizedValue = normalizeNeighborhoodName(value);

    return (
        <Combobox
            autoComplete="address-level3"
            label="Bairro"
            listLabel="Bairros disponíveis"
            placeholder={placeholder}
            value={value}
            className={className}
            onChange={onChange}
            onSelect={rule => onChange(rule.neighborhood)}
            options={options}
            optionKey={rule => rule.neighborhood}
            isSelected={rule => [rule.neighborhood, ...(rule.aliases || [])]
                .map(normalizeNeighborhoodName).filter(Boolean).includes(normalizedValue)}
            renderOption={rule => <span className="truncate">{rule.neighborhood}</span>}
        />
    );
}
