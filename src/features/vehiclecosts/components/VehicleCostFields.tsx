/**
 * Which cost, which truck, how many litres and what the odometer read. Shows
 * only what the line's cost calls for, and nothing on a line that has nothing
 * to do with a truck.
 */
import { Field, SelectInput } from "@/components/common/Field";
import { NumberInput } from "@/components/common/NumberInput";
import {
  odometerHint, type CostQuestion, type Truck, type VehicleCost,
} from "@/features/vehiclecosts/lib/vehicleCost";
import { cn } from "@/lib/utils";

interface VehicleCostFieldsProps {
  /** Unique per line; the inputs' ids start with it. */
  id: string;
  question: CostQuestion;
  value: VehicleCost;
  onChange: (patch: Partial<VehicleCost>) => void;
  trucks: Truck[];
  /** Money coming back: everything here may be left empty. */
  refund?: boolean;
  problems?: Record<string, string>;
  className?: string;
}

export function VehicleCostFields({ id, question, value, onChange, trucks, refund, problems = {}, className }: VehicleCostFieldsProps) {
  if (question.choices.length === 0 && question.rule === "none") return null;
  const truck = trucks.find((t) => t.id === value.vehicleId);
  const hint = odometerHint(truck, value.odometerKm);
  return (
    <div className={cn("flex flex-wrap items-start gap-2", className)}>
      {question.choices.length > 0 && (
        <Field label="Jenis biaya" htmlFor={`${id}-kind`} required={!refund} className="w-44">
          <SelectInput id={`${id}-kind`} value={question.category?.code ?? ""} invalid={!!problems.expense_category}
            onChange={(e) => onChange({ expenseCategory: e.target.value })}>
            <option value="">Pilih</option>
            {question.choices.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </SelectInput>
        </Field>
      )}
      {question.rule !== "none" && (
        <>
          <Field label="Truk" htmlFor={`${id}-truck`} required={question.rule === "required" && !refund} className="w-40"
            hint={trucks.length === 0 ? "Belum ada truk aktif di Armada." : undefined}>
            <SelectInput id={`${id}-truck`} value={value.vehicleId} invalid={!!problems.vehicle_id}
              onChange={(e) => onChange({ vehicleId: e.target.value })}>
              <option value="">{question.rule === "required" && !refund ? "Pilih" : "Tanpa truk"}</option>
              {/* A truck retired since is still this line's truck. */}
              {value.vehicleId && !truck && <option value={value.vehicleId}>Truk sebelumnya</option>}
              {trucks.map((t) => <option key={t.id} value={t.id}>{t.plateNumber}</option>)}
            </SelectInput>
          </Field>
          {value.vehicleId && question.asksLitres && (
            <Field label="Liter" htmlFor={`${id}-litres`} className="w-24">
              <NumberInput id={`${id}-litres`} placeholder="0" value={value.litres} onValueChange={(litres) => onChange({ litres })} />
            </Field>
          )}
          {value.vehicleId && (
            <Field label="Odometer (km)" htmlFor={`${id}-odometer`} className="w-52"
              hint={hint && <span className={hint.warning ? "text-rust-ink" : undefined}>{hint.text}</span>}>
              <NumberInput id={`${id}-odometer`} decimals={0} placeholder="0" value={value.odometerKm}
                onValueChange={(odometerKm) => onChange({ odometerKm })} />
            </Field>
          )}
        </>
      )}
    </div>
  );
}
