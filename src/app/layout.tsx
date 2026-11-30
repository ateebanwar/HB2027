import type { Metadata, Viewport } from 'next';
import { Noto_Nastaliq_Urdu } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';

const notoNastaliq = Noto_Nastaliq_Urdu({
  weight: ['400', '700'],
  subsets: ['arabic'],
  display: 'swap',
  variable: '--font-nastaleeq',
});

export const metadata: Metadata = {
  title: 'Qasr-e-Kainaat — قصرِ کائنات',
  description: 'Nocturnal interactive celestial palace of Urdu poetry, memory, and light.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#040809',
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" className={notoNastaliq.variable}>
      <body className="bg-[#040809] text-[#f4efe4] antialiased">{children}</body>
    </html>
  );
}
