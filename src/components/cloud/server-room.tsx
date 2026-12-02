import styles from "./region-pages.module.css";

// A fixed pseudo-random sequence, so the room looks the same on the server and in the browser.
const rand = (i: number, salt: number) => {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

const RACKS = 18;
const UNITS = 22;

/**
 * The server room behind the region step: a wall of dim cabinets fading up into the dark, with a
 * few status lights blinking on their own beat. Decoration only.
 */
export function ServerRoom() {
  return (
    <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden" aria-hidden="true">
      <div className="absolute inset-x-0 bottom-0 flex h-[78%] items-end gap-3 px-3">
        {Array.from({ length: RACKS }, (_, r) => (
          <div key={r} className="flex h-full min-w-0 flex-1 flex-col justify-end gap-[5px] border-x-2 border-t-2 border-[#eceae3]/[0.1] px-1.5 pt-2" style={{ height: `${72 + rand(r, 1) * 28}%` }}>
            {Array.from({ length: UNITS }, (_, u) => {
              const lit = rand(r, u + 2) > 0.72;
              const warm = rand(u, r + 9) > 0.86;
              return (
                <div key={u} className="relative h-2.5 shrink-0 bg-[#eceae3]/[0.06]">
                  {lit ? (
                    <span
                      className={`absolute right-1 top-[3px] size-1 ${warm ? "bg-[#f4d44d]" : "bg-[#eceae3]/45"} ${styles.led}`}
                      style={{ animationDelay: `${-Math.round(rand(u, r) * 1600)}ms`, animationDuration: `${1200 + Math.round(rand(r, u) * 1400)}ms` }}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {/* The wall fades into the dark towards the heading, and the floor line grounds it. */}
      <div className="absolute inset-0 bg-[linear-gradient(to_bottom,#090909_0%,#090909_16%,rgba(9,9,9,0.4)_55%,rgba(9,9,9,0)_100%)]" />
      <div className="absolute inset-x-0 bottom-0 h-[2px] bg-[#eceae3]/15" />
    </div>
  );
}
