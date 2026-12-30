"use client";

const STARS = [
  { top: "7%", left: "9%", size: 12, delay: "0s", duration: "4.2s", sparkle: true },
  { top: "14%", left: "26%", size: 5, delay: "1.1s", duration: "5.1s", sparkle: false },
  { top: "9%", left: "48%", size: 10, delay: "0.6s", duration: "4.8s", sparkle: true },
  { top: "18%", left: "69%", size: 6, delay: "1.9s", duration: "3.9s", sparkle: false },
  { top: "11%", left: "87%", size: 14, delay: "0.3s", duration: "5.4s", sparkle: true },
  { top: "28%", left: "14%", size: 6, delay: "2.2s", duration: "4.6s", sparkle: false },
  { top: "32%", left: "82%", size: 8, delay: "1.5s", duration: "4.1s", sparkle: true },
  { top: "44%", left: "5%", size: 10, delay: "0.8s", duration: "5.6s", sparkle: true },
  { top: "52%", left: "92%", size: 6, delay: "2.6s", duration: "4.4s", sparkle: false },
  { top: "66%", left: "18%", size: 8, delay: "1.3s", duration: "4.9s", sparkle: true },
  { top: "71%", left: "77%", size: 12, delay: "0.4s", duration: "5.2s", sparkle: true },
  { top: "82%", left: "34%", size: 5, delay: "2.1s", duration: "4.3s", sparkle: false },
  { top: "88%", left: "62%", size: 9, delay: "0.9s", duration: "4.7s", sparkle: true },
  { top: "78%", left: "90%", size: 6, delay: "1.7s", duration: "5.0s", sparkle: false },
  { top: "22%", left: "41%", size: 4, delay: "2.8s", duration: "3.8s", sparkle: false },
  { top: "58%", left: "53%", size: 4, delay: "1.4s", duration: "4.5s", sparkle: false },
];

export function StarlightBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden select-none"
    >
      {/* Warm champagne starlight halos */}
      <div className="animate-float-slow absolute -top-24 left-1/4 h-96 w-96 rounded-full bg-amber-200/20 blur-3xl" />
      <div
        className="animate-float-slow absolute top-1/3 -right-20 h-80 w-80 rounded-full bg-orange-100/30 blur-3xl"
        style={{ animationDelay: "2.5s" }}
      />
      <div
        className="animate-float-slow absolute -bottom-24 left-1/3 h-96 w-96 rounded-full bg-yellow-100/25 blur-3xl"
        style={{ animationDelay: "4s" }}
      />

      {/* Delicate twinkling starlight motes */}
      {STARS.map((star, idx) => (
        <span
          key={idx}
          className="animate-twinkle absolute"
          style={{
            top: star.top,
            left: star.left,
            animationDelay: star.delay,
            animationDuration: star.duration,
          }}
        >
          {star.sparkle ? (
            <svg
              width={star.size}
              height={star.size}
              viewBox="0 0 24 24"
              fill="none"
              className="text-amber-500/55 drop-shadow-[0_0_6px_rgba(217,119,6,0.35)]"
            >
              <path
                d="M12 1L14.3 9.7L23 12L14.3 14.3L12 23L9.7 14.3L1 12L9.7 9.7L12 1Z"
                fill="currentColor"
              />
            </svg>
          ) : (
            <span
              className="block rounded-full bg-amber-500/45 shadow-[0_0_8px_rgba(217,119,6,0.35)]"
              style={{ width: star.size, height: star.size }}
            />
          )}
        </span>
      ))}
    </div>
  );
}
