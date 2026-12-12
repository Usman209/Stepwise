import { Global, Module } from '@nestjs/common';
import { AppConfig } from '../config/app-config.service';
import { AI_PROVIDER } from './ai-provider';
import { AnthropicProvider } from './anthropic.provider';
import { FakeAiProvider } from './fake.provider';
import { PromptRegistry } from './prompt-registry.service';

@Global()
@Module({
  providers: [
    PromptRegistry,
    {
      provide: AI_PROVIDER,
      inject: [AppConfig],
      useFactory: (config: AppConfig) =>
        config.ai.provider === 'anthropic' ? new AnthropicProvider() : new FakeAiProvider(),
    },
  ],
  exports: [AI_PROVIDER, PromptRegistry],
})
export class AiModule {}
