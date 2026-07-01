import { SignUp } from "@clerk/nextjs";
import type { Appearance } from "@clerk/types";

const sunnirVariables = {
  colorPrimary: "#F5E6B8",
  colorPrimaryForeground: "#2c3e50",
  colorBackground: "rgba(255,252,245,0.75)",
  colorInput: "rgba(255,255,255,0.85)",
  colorInputForeground: "#2c3e50",
  colorForeground: "#2c3e50",
  colorMutedForeground: "#5a6c7d",
  colorBorder: "rgba(204,204,204,0.7)",
  colorRing: "rgba(245,230,184,0.8)",
  colorShadow: "rgba(0,0,0,0.04)",
  borderRadius: "1rem",
};

const sunnirElements = {
  card: "shadow-[0_1px_3px_rgba(0,0,0,0.04)] backdrop-blur-xl border border-[rgba(204,204,204,0.6)] rounded-2xl",
  cardBox: "shadow-[0_1px_3px_rgba(0,0,0,0.04)] backdrop-blur-xl border border-[rgba(204,204,204,0.6)] rounded-2xl",
  headerTitle: "text-[#2c3e50] font-medium",
  headerSubtitle: "text-[#5a6c7d]",
  formFieldInput:
    "bg-white/80 border border-[rgba(204,204,204,0.8)] rounded-xl focus:ring-2 focus:ring-[rgba(245,230,184,0.8)] focus:border-[#CCCCCC]",
  formButtonPrimary:
    "bg-[#F5E6B8] text-[#2c3e50] hover:bg-[#EDDCA8] rounded-xl border-0 shadow-none font-medium",
  footerActionLink: "text-[#5a6c7d] hover:text-[#2c3e50]",
  formResendCodeLink: "text-[#5a6c7d] hover:text-[#2c3e50]",
  dividerLine: "bg-[rgba(204,204,204,0.5)]",
  dividerText: "text-[#5a6c7d]",
  socialButtonsBlockButton:
    "border border-[rgba(204,204,204,0.7)] bg-white/70 hover:bg-white/90 rounded-xl text-[#2c3e50]",
};

const appearance: Appearance = {
  variables: sunnirVariables,
  elements: Object.fromEntries(
    Object.entries(sunnirElements).map(([k, v]) => [k, { className: v }])
  ) as Appearance["elements"],
};

const noiseSvg = `url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`;

export default function SignUpPage() {
  return (
    <div
      className="flex min-h-screen flex-col items-center justify-center px-4 py-12"
      style={{
        background:
          "linear-gradient(160deg, #FEF29C 0%, #FDF8E8 40%, #FEFCF5 100%)",
      }}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.04]"
        style={{ backgroundImage: noiseSvg }}
        aria-hidden
      />
      <div className="relative z-10 mb-6 text-center">
        <h1 className="text-xl font-semibold text-[#2c3e50]">SunNir</h1>
        <p className="mt-1 text-sm text-[#5a6c7d]">登录后一起去晒晒</p>
      </div>
      <div className="relative z-10">
        <SignUp
          appearance={appearance}
          afterSignUpUrl="/"
          signInUrl="/sign-in"
        />
      </div>
    </div>
  );
}
