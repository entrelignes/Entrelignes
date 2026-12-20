import React from 'react';

export const SpeakWordContext = React.createContext<
  ((speechText: string) => Promise<void>) | undefined
>(undefined);
