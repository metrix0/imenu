"use client";

import { useState } from "react";
import DevPage from "@/components/dev/DevPage";
import QualityAssuranceSection from "@/components/dev/QualityAssuranceSection";
import PlusSetupSection from "@/components/dev/PlusSetupSection";
import PlusUsageSection from "@/components/dev/PlusUsageSection";
import ShortcutDatePicker from "@/components/ui/ShortcutDatePicker";
import { getDateRangeForDays } from "@/lib/utils/dateRange";

export default function Page() {
    const [range, setRange] = useState(() => getDateRangeForDays(7));
    return <DevPage title="Quality Assurance" actions={<ShortcutDatePicker value={range} onChange={setRange} />}>
        <PlusUsageSection />
        <PlusSetupSection range={range} />
        <QualityAssuranceSection key={range.startDate + "|" + range.endDate} range={range} />
    </DevPage>;
}
