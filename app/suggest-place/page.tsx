import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Suggest a Sunny Place · SunNir",
  description:
    "Recommend your favourite sunny-day spots in Auckland — parks, beaches, cafés, hidden gems and more. Choose the English or Chinese form.",
};

const CHINESE_FORM_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLSfFiCtl_yaP9faoTO9qFFqUG49hPs2uCv_inY8J1HC6rsC5yQ/viewform";
const ENGLISH_FORM_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLSc4p6R6y6AeCpf00fOiHlFovRerLCDWrdE1qb7JAu9RyyiJuQ/viewform";

const PLACE_TYPES = [
  "Parks",
  "Beaches",
  "Coastal walks",
  "Viewpoints",
  "Cafés",
  "Cute shops",
  "Markets",
  "Galleries",
  "Bookstores",
  "Hidden gems",
];

export default function SuggestPlacePage() {
  return (
    <div className="min-h-screen bg-[#FDF6EC] text-[#3d3427]">
      <main className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-5 py-12 sm:px-6 sm:py-16">
        {/* Hero */}
        <header className="flex flex-col items-center gap-3 text-center">
          <span className="text-4xl" aria-hidden>
            ☀️
          </span>
          <h1 className="text-3xl font-bold tracking-tight text-[#2f2a1f] sm:text-4xl">
            SunNir
          </h1>
          <p className="text-lg font-medium text-[#7a5a2f] sm:text-xl">
            Find your next sunny place in Auckland.
          </p>
        </header>

        {/* Story */}
        <section className="rounded-3xl bg-white/80 p-6 shadow-sm ring-1 ring-[#f0e2c9] sm:p-8">
          <div className="space-y-4 text-[15px] leading-relaxed text-[#4a4133] sm:text-base">
            <p>
              SunNir helps you find relaxing places to go in Auckland based on
              the weather, distance, place type, and your mood ☀️
            </p>
            <p>
              Think beaches, parks, coastal walks, cafés, cute shops, and little
              hidden gems.
            </p>
            <p>
              I started this because I love wandering around Auckland when I need
              a break from my daily routine. It helps me slow down, recharge, and
              feel more connected to the city, but it can still take time to
              decide where to go.
            </p>
            <p>
              Now I’m collecting local favourites to build a better sunny-day
              guide. Got a place you love? Tell me!
            </p>
          </div>
        </section>

        {/* Place types */}
        <section className="rounded-3xl bg-[#FFF3DA] p-6 shadow-sm ring-1 ring-[#f2e3c1] sm:p-8">
          <h2 className="text-lg font-semibold text-[#2f2a1f]">
            What kind of places can you recommend?
          </h2>
          <ul className="mt-4 flex flex-wrap gap-2">
            {PLACE_TYPES.map((type) => (
              <li
                key={type}
                className="rounded-full bg-white/90 px-3.5 py-1.5 text-sm font-medium text-[#7a5a2f] ring-1 ring-[#f0d9a8]"
              >
                {type}
              </li>
            ))}
          </ul>
        </section>

        {/* Prize draw note */}
        <section className="rounded-3xl border border-dashed border-[#e9b84a] bg-[#FFF8E7] p-5 text-center sm:p-6">
          <p className="text-[15px] leading-relaxed text-[#8a6316] sm:text-base">
            <span className="mr-1" aria-hidden>
              🎁
            </span>
            As a small thank-you, 2 form responses will be randomly selected to
            receive <span className="font-semibold">NZD 20 cash</span> each. Each
            form submission counts as one entry.
          </p>
        </section>

        {/* CTAs */}
        <section className="flex flex-col gap-5">
          <h2 className="text-center text-lg font-semibold text-[#2f2a1f]">
            Choose your preferred language
          </h2>

          <a
            href={ENGLISH_FORM_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex w-full items-center justify-center rounded-2xl bg-[#f5a623] px-6 py-4 text-lg font-semibold text-white shadow-sm transition-colors hover:bg-[#e6941a] focus:outline-none focus:ring-2 focus:ring-[#e6941a] focus:ring-offset-2 focus:ring-offset-[#FDF6EC]"
          >
            English Form
          </a>

          <div className="flex flex-col gap-3">
            <a
              href={CHINESE_FORM_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-center rounded-2xl bg-[#e8772e] px-6 py-4 text-lg font-semibold text-white shadow-sm transition-colors hover:bg-[#d5691f] focus:outline-none focus:ring-2 focus:ring-[#d5691f] focus:ring-offset-2 focus:ring-offset-[#FDF6EC]"
            >
              中文表单
            </a>

            {/* Chinese explanation — a compact, visually separated note */}
            <div className="rounded-2xl bg-white/80 p-5 text-[15px] leading-7 text-[#4a4133] ring-1 ring-[#f0e2c9]">
              <p>
                SunNir
                是一个为奥克兰生活设计的小工具，希望帮助大家根据天气、距离、地点类型和心情，找到适合放松一下的地方。
              </p>
              <p className="mt-3">
                如果你有喜欢的奥克兰公园、海边、步道、咖啡店、小店、市集等地方，欢迎通过中文表单推荐给我们。我们会从填写表单的参与者中随机抽取
                2 位，每人送出 NZD 20 现金。谢谢！
              </p>
            </div>
          </div>
        </section>

        {/* Privacy note */}
        <section className="rounded-2xl bg-[#f6efe1] p-5 text-sm leading-relaxed text-[#6b6252]">
          <p>
            <span className="font-semibold text-[#5a5241]">Privacy note: </span>
            Your recommendation may be used to build the SunNir Auckland places
            database. Your contact details, if provided, will only be used for
            the prize draw and will not be publicly shared.
          </p>
        </section>

        {/* Back to app */}
        <footer className="flex flex-col items-center gap-2 pt-2 text-center">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium text-[#7a5a2f] underline-offset-4 transition-colors hover:text-[#d5691f] hover:underline"
          >
            ← Try SunNir
          </Link>
        </footer>
      </main>
    </div>
  );
}
