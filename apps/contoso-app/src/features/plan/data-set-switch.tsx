import { Switch } from "@/features/contoso/retailers";
import type { DataSet } from "@/queries/plan/overview";
import { NOTE, useWords } from "./shared";

/** Our sales or Sell-out: the switch at the top of each page of Plan, with what the chosen one sets against the plan. */
export function DataSetSwitch({ value, onChange }: { value: DataSet; onChange: (set: DataSet) => void }) {
    const { t } = useWords();
    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Switch<"1" | "2">
                label={t.dataSet}
                value={String(value) as "1" | "2"}
                onChange={(next) => onChange(next === "2" ? 2 : 1)}
                options={[{ id: "1", label: t.own }, { id: "2", label: t.sellOut }]}
            />
            <p className={`max-w-xl ${NOTE}`}>{value === 1 ? t.tipOwn : t.tipSellOut}</p>
        </div>
    );
}
