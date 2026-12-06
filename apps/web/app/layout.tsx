import type { Metadata } from 'next';
import './globals.css';
import { LanguageSwitch } from '@/components/language-switch';

export const metadata: Metadata = {
  title: 'Tangazo AI — Swahili Video Studio for Tanzania',
  description:
    'Create advertising videos in Tanzanian Swahili with a single Master Avatar, then download or post directly to TikTok, Instagram and Facebook.',
  metadataBase: new URL('https://studio.sharuma.com'),
  openGraph: {
    title: 'Tangazo AI',
    description:
      'AI video studio for Tanzanian businesses. Write, render, download, post.',
    type: 'website',
    locale: 'en_US',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <LanguageSwitch />
      </body>
    </html>
  );
}
