import styles from "./region-pages.module.css";

// A fixed pseudo-random sequence, so the room looks the same on the server and in the browser.
const rand = (i: number, salt: number) => {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

const RACKS = 18;
const UNITS = 22;

/** The room behind the cabinet: night (dark), day (cream wall), floor (cream wall, dark floor) or plan (drawing paper). */
export type RoomLook = "night" | "day" | "floor" | "plan";

/** Page colours per look: the background, the text, and how the page's lines and muted text are tinted. */
export const ROOM: Record<RoomLook, { page: string; ink: "cream" | "ink"; shadow: string }> = {
  night: { page: "bg-[#090909]", ink: "cream", shadow: "#f4d44d" },
  day: { page: "bg-[#eceae3]", ink: "ink", shadow: "#090909" },
  floor: { page: "bg-[#eceae3]", ink: "ink", shadow: "#f4d44d" },
  plan: { page: "bg-[#eceae3]", ink: "ink", shadow: "#090909" },
};

/**
 * The server room behind the region step: a wall of cabinets with a few status lights blinking on
 * their own beat, drawn to suit the page's look. Decoration only.
 */
export function ServerRoom({ look = "night" }: { look?: RoomLook }) {
  const dark = look === "night";
  const line = dark ? "border-[#eceae3]/[0.1]" : look === "plan" ? "border-dashed border-[#090909]/25" : "border-[#090909]/[0.14]";
  const unit = dark ? "bg-[#eceae3]/[0.06]" : look === "plan" ? "border border-dashed border-[#090909]/[0.12]" : "bg-[#090909]/[0.07]";
  const light = dark ? "bg-[#eceae3]/45" : "bg-[#090909]/50";
  return (
    <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden" aria-hidden="true">
      {look === "plan" ? (
        <div className="absolute inset-0 bg-[linear-gradient(#0909090d_1px,transparent_1px),linear-gradient(90deg,#0909090d_1px,transparent_1px)] bg-[size:24px_24px]" />
      ) : null}
      {look === "floor" ? (
        // A dark floor from the cabinet's middle down, its tiles running away from the viewer.
        <div className="absolute inset-x-0 bottom-0 top-[62%] bg-[#090909] bg-[linear-gradient(90deg,#eceae312_2px,transparent_2px),linear-gradient(#eceae312_2px,transparent_2px)] bg-[size:96px_100%,100%_48px]" />
      ) : null}
      <div className={`absolute inset-x-0 flex items-end gap-3 px-3 ${look === "floor" ? "bottom-[38%] h-[46%]" : "bottom-0 h-[78%]"}`}>
        {Array.from({ length: RACKS }, (_, r) => (
          <div key={r} className={`flex h-full min-w-0 flex-1 flex-col justify-end gap-[5px] border-x-2 border-t-2 px-1.5 pt-2 ${line}`} style={{ height: `${72 + rand(r, 1) * 28}%` }}>
            {Array.from({ length: UNITS }, (_, u) => {
              const lit = look !== "plan" && rand(r, u + 2) > 0.72;
              const warm = rand(u, r + 9) > 0.86;
              return (
                <div key={u} className={`relative h-2.5 shrink-0 ${unit}`}>
                  {lit ? (
                    <span
                      className={`absolute right-1 top-[3px] size-1 ${warm ? "bg-[#f4d44d]" : light} ${styles.led}`}
                      style={{ animationDelay: `${-Math.round(rand(u, r) * 1600)}ms`, animationDuration: `${1200 + Math.round(rand(r, u) * 1400)}ms` }}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {/* The wall fades out towards the heading so the text sits on a clean page. */}
      <div className={`absolute inset-x-0 top-0 ${look === "floor" ? "h-[40%]" : "h-full"} ${dark ? "bg-[linear-gradient(to_bottom,#090909_0%,#090909_16%,rgba(9,9,9,0.4)_55%,rgba(9,9,9,0)_100%)]" : "bg-[linear-gradient(to_bottom,#eceae3_0%,#eceae3_16%,rgba(236,234,227,0.45)_55%,rgba(236,234,227,0)_100%)]"}`} />
      {look !== "floor" ? <div className={`absolute inset-x-0 bottom-0 h-[2px] ${dark ? "bg-[#eceae3]/15" : "bg-[#090909]/20"}`} /> : null}
    </div>
  );
}
