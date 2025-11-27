import { Metadata } from 'next';
import { getUser } from '@/lib/supabase/server';
import JournalClubClient from './journal-club-client';

export const metadata: Metadata = {
  title: 'Journal Club PPT Generator | SmartDNBPrep',
  description: 'AI-powered journal club presentation generator. Upload your research paper PDF and get a complete presentation package in minutes.',
};

export default async function JournalClubPage() {
  const user = await getUser();

  return (
    <JournalClubClient
      initialUser={user ? {
        email: user.email || '',
        name: user.user_metadata?.full_name || user.email?.split('@')[0] || 'User',
      } : null}
    />
  );
}
