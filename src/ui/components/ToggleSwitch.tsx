import { Field, Label, Description, Switch } from "@headlessui/react";

interface ToggleSwitchProps {
  readonly label: string;
  readonly description?: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}

export function ToggleSwitch({
  label,
  description,
  checked,
  onChange,
}: ToggleSwitchProps) {
  return (
    <Field className="flex items-center justify-between gap-3 py-2">
      <div className="min-w-0 flex-1">
        <Label className="block cursor-pointer text-[12.5px] font-semibold text-slate-100">
          {label}
        </Label>
        {description ? (
          <Description className="mt-0.5 text-[11px] leading-snug text-slate-400">
            {description}
          </Description>
        ) : null}
      </div>
      <Switch
        checked={checked}
        onChange={onChange}
        className="group relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-white/10 bg-[#080a0e] transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70 data-checked:border-emerald-500/60 data-checked:bg-emerald-500"
      >
        <span className="inline-block size-3.5 translate-x-0.5 rounded-full bg-slate-300 shadow-sm transition-transform duration-150 group-data-checked:translate-x-[17px] group-data-checked:bg-[#04130d]" />
      </Switch>
    </Field>
  );
}
