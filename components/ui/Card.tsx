import * as React from "react";

type CardProps = React.HTMLAttributes<HTMLDivElement>;

export default function Card({ className = "", ...props }: CardProps) {
    const isOrderCard = className.split(/\s+/).includes("panel-order");

    return (
        <div
            data-ui="card"
            className={`rounded-[10px] bg-white ${isOrderCard ? "!p-0 border border-[#e2e5e9] border-l-[3px] !shadow-none" : "border panel-control-border border-[#e2e5e9] p-5 shadow-[0_0_0_1px_#e2e5e9]"} ${className}`}
            {...props}
        />
    );
}
