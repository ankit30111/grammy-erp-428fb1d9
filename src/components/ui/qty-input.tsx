import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";

interface QtyInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> {
  value: number;
  onChange: (value: number) => void;
}

/** A quantity. The text stays as it is typed, so "0.5" kg can be entered; an empty field is 0. */
export function QtyInput({ value, onChange, ...props }: QtyInputProps) {
  const [text, setText] = useState(value ? String(value) : "");
  useEffect(() => { setText((now) => ((parseFloat(now) || 0) === value ? now : value ? String(value) : "")); }, [value]);
  return <Input type="number" min={0} step="any" placeholder="0" value={text} onChange={(e) => { setText(e.target.value); onChange(parseFloat(e.target.value) || 0); }} {...props} />;
}
