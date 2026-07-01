"use client";

import { Sun } from "lucide-react";

type ButtonState = "idle" | "searching" | "found";

interface FindSunButtonProps {
  buttonState: ButtonState;
  onFindSun: () => void;
  onPinClick: () => void;
}

export function FindSunButton({
  buttonState,
  onFindSun,
  onPinClick,
}: FindSunButtonProps) {
  const isFound = buttonState === "found";

  return (
    <div className="relative flex flex-1 flex-col items-center justify-center px-6">
      {/* 大圆按钮：idle / searching */}
      <button
        type="button"
        onClick={onFindSun}
        disabled={buttonState === "searching"}
        className={`relative flex h-48 w-48 flex-col items-center justify-center rounded-full shadow-lg transition-all duration-500 ease-out focus:outline-none focus:ring-2 focus:ring-[#2c3e50]/30 focus:ring-offset-2 disabled:pointer-events-none disabled:opacity-80 ${
          isFound
            ? "pointer-events-none scale-0 opacity-0"
            : "scale-100 opacity-100"
        }`}
        style={{
          backgroundColor: isFound ? "#FAE0B5" : "#C2D1E8",
        }}
        aria-busy={buttonState === "searching"}
        aria-label={buttonState === "searching" ? "正在寻找阳光" : "去晒晒"}
      >
        <Sun className="h-20 w-20 text-[#e67e22]" strokeWidth={1.8} aria-hidden />
        <span className="mt-2 text-xl font-semibold text-[#2c3e50]">去晒晒</span>
      </button>

      {/* 小 pin：found */}
      <button
        type="button"
        onClick={onPinClick}
        className={`absolute left-1/2 top-1/3 z-10 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center transition-all duration-500 ease-out focus:outline-none focus:ring-2 focus:ring-[#2c3e50]/30 focus:ring-offset-2 ${
          isFound ? "scale-100 opacity-100" : "pointer-events-none scale-0 opacity-0"
        }`}
        aria-label="聚焦到阳光位置"
      >
        <div
          className="flex flex-col items-center drop-shadow-md"
          style={{ filter: "drop-shadow(0 2px 4px rgba(0,0,0,0.12))" }}
        >
          <div
            className="flex h-11 w-11 items-center justify-center rounded-full"
            style={{ backgroundColor: "#e67e22" }}
          >
            <Sun className="h-5 w-5 text-white" strokeWidth={2} aria-hidden />
          </div>
          <div
            className="h-0 w-0 border-x-[22px] border-b-[14px] border-x-transparent"
            style={{ borderBottomColor: "#e67e22", marginTop: -2 }}
          />
        </div>
      </button>
    </div>
  );
}
