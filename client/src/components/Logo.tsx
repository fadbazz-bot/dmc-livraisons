import { cn } from "@/lib/cn";

/** Logo DMC. « complet » = avec la signature « La Solution Professionnelle », « compact » = sans. */
export function Logo({ variante = "complet", className }: { variante?: "complet" | "compact"; className?: string }) {
  const fichier = variante === "complet" ? "logo-dmc.png" : "logo-dmc-compact.png";
  return (
    <img
      src={`${import.meta.env.BASE_URL}${fichier}`}
      alt="DMC, la solution professionnelle"
      className={cn("block h-auto select-none", className)}
      draggable={false}
    />
  );
}
