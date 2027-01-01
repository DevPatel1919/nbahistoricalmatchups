import { useId } from "react";
import { jerseySvg, mysteryKit, type Kit } from "../../mystery/jersey";

interface Props {
  /** The solved team's jersey, or only its colours, or null while nothing is known. */
  kit: Kit | null;
  colors?: string[];
  number: string;
  label: string;
}

const UNKNOWN = ["#4a3670", "#8a73b5"];

export default function Jersey({ kit, colors = UNKNOWN, number, label }: Props) {
  const id = "jersey" + useId().replace(/[^a-zA-Z0-9]/g, "");
  // The markup is drawn by jersey.ts from our own static data, never from anything a visitor typed.
  const svg = jerseySvg(kit ?? mysteryKit(colors), number, id);
  return <span className="mystery-jersey" role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: svg }} />;
}
