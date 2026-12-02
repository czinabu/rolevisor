import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Job search",
  alternates: { canonical: "/job-search" },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
