import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Find jobs",
  alternates: { canonical: "/job-search" },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
