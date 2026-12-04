import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Boarding Houses near VSU",
  description:
    "Compare verified boarding houses near Visayas State University by rent, move-in cash, available slots, amenities, curfew, and walking time to your college.",
};

export default function BoardingHousesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
