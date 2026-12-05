import { AuthCallbackScreen } from '@covery/mobile-core/react';
import { router, useLocalSearchParams } from 'expo-router';

export default function AuthCallback() {
  const params = useLocalSearchParams();
  return <AuthCallbackScreen params={params} onDone={() => router.replace('/')} />;
}
