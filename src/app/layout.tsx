import type { Metadata } from 'next';
import { Baloo_2, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const baloo = Baloo_2({
  weight: '800',
  subsets: ['latin'],
  variable: '--font-baloo',
});

const jakarta = Plus_Jakarta_Sans({
  weight: ['400', '500', '600', '700'],
  subsets: ['latin'],
  variable: '--font-jakarta',
});

export const metadata: Metadata = {
  title: 'Bhai study orchestrator',
  description: 'Tera study scene, Bhai sambhalega',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${baloo.variable} ${jakarta.variable}`}>
      <body>{children}</body>
    </html>
  );
}
