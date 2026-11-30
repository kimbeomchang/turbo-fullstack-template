import type { Meta, StoryObj } from '@storybook/react-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { HealthPanel } from './health-panel';
import { healthFailure, healthSuccess } from './mocks/handlers';

function StoryPanel() {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <HealthPanel />
    </QueryClientProvider>
  );
}

const meta = { title: 'API health', component: StoryPanel } satisfies Meta<typeof StoryPanel>;
export default meta;

export const Healthy: StoryObj<typeof meta> = { parameters: { handlers: [healthSuccess()] } };
export const Unavailable: StoryObj<typeof meta> = { parameters: { handlers: [healthFailure()] } };
