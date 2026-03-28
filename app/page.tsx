"use client";

import dynamic from "next/dynamic";

const ReviewzonWorkbench = dynamic(
  () =>
    import("@/components/reviewzon-workbench").then((module) => module.ReviewzonWorkbench),
  {
    ssr: false,
  },
);

export default function Home() {
  return <ReviewzonWorkbench />;
}
