import Anthropic from '@anthropic-ai/sdk';
import { AnthropicFoundry } from '@anthropic-ai/foundry-sdk';
import { UserDataFunctions, UserThrownError, type AudienceType, type RayfinContext } from '@microsoft/fabric-user-data-functions';
import { SYSTEM_PROMPT, TOOLS } from './chat/prompt.js';

const udf = new UserDataFunctions();

/** The model deployment of Contoso on the Foundry resource of the client chats. */
const DEPLOYMENT = 'contoso-claude-sonnet-5-5';
const BASE_URL = 'https://YOUR-FOUNDRY-RESOURCE.services.ai.azure.com/anthropic';
const MAX_MESSAGES = 200;
const MAX_MESSAGES_CHARS = 200_000;
// A function call runs at most 240 seconds, so the request stops earlier and retries once at most.
const REQUEST_TIMEOUT_MS = 110_000;

/** The reply of one Claude turn: the stop reason and the content blocks as JSON, as the Claude API returns them. */
type ChatTurn = { stopReason: string; content: string };

function readMessages(messages: string): Anthropic.MessageParam[] {
  if (typeof messages !== 'string' || messages.length > MAX_MESSAGES_CHARS) {
    throw new UserThrownError('The conversation is too long; start a new chat.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(messages);
  } catch {
    throw new UserThrownError('The conversation is not valid JSON.');
  }
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > MAX_MESSAGES) {
    throw new UserThrownError('The conversation is empty or too long; start a new chat.');
  }
  // Only the function speaks as the system: a message of any other role is refused.
  for (const message of parsed) {
    const role = (message as { role?: unknown } | null)?.role;
    if (role !== 'user' && role !== 'assistant') {
      throw new UserThrownError('The conversation holds a message without a valid role.');
    }
  }
  return parsed as Anthropic.MessageParam[];
}

/**
 * Runs one Claude turn of the chat and returns the reply.
 *
 * The browser holds the conversation, runs the tool calls of Claude as DAX through the connector
 * as the signed-in user, and sends the rows back in the next call. This function holds the
 * instructions and the catalogue, and calls Claude on Microsoft Foundry with the token of the app.
 * Logs only the user id, the deployment, the tokens and the duration: never a question, a reply or a row.
 */
udf.func('chatTurn', async (ctx: RayfinContext<Record<string, never>, AudienceType.AzureAI>, messages: string): Promise<ChatTurn> => {
  const conversation = readMessages(messages);
  const started = Date.now();
  const today = new Date().toISOString().slice(0, 10);

  const client = new AnthropicFoundry({
    baseURL: BASE_URL,
    azureADTokenProvider: async () => ctx.Tokens.AzureAI,
    timeout: REQUEST_TIMEOUT_MS,
    maxRetries: 1,
  });

  let response: Anthropic.Message;
  try {
    response = await client.messages.create({
      model: DEPLOYMENT,
      max_tokens: 16000,
      output_config: { effort: 'medium' },
      system: [
        { type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
        { type: 'text', text: `Today is ${today}.` },
      ],
      tools: TOOLS,
      messages: conversation,
    });
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
      // The status, Foundry's error code and whether the token of the app arrived tell a missing role from a refused token.
      // Foundry's message of a refused call names the principal and the permission it lacks, never a part of the conversation.
      const code = (error.error as { error?: { code?: unknown; type?: unknown; message?: unknown } } | undefined)?.error;
      const said = typeof code?.message === 'string' ? code.message.slice(0, 400) : '';
      const detail = [`status ${error.status}`, typeof code?.code === 'string' ? `code ${code.code}` : typeof code?.type === 'string' ? `type ${code.type}` : '', ctx.Tokens.AzureAI ? 'token present' : 'no token', said]
        .filter(Boolean)
        .join(', ');
      console.log(`chatTurn: user ${ctx.user.id}, deployment ${DEPLOYMENT}, refused by the model: ${detail}`);
      throw new UserThrownError(`The assistant is not set up: the app may not call the model (${detail}).`);
    }
    if (error instanceof Anthropic.NotFoundError) {
      throw new UserThrownError('The assistant is not set up: the model deployment was not found.');
    }
    if (error instanceof Anthropic.RateLimitError) {
      throw new UserThrownError('The assistant is busy; try again later.');
    }
    if (error instanceof Anthropic.APIConnectionError) {
      throw new UserThrownError('The assistant did not answer in time.');
    }
    if (error instanceof Anthropic.APIError) {
      throw new UserThrownError(`The assistant failed with status ${error.status}.`);
    }
    // Only the kind of the error is logged and shown, never its text, which could hold a part of the conversation.
    const kind = error instanceof Error ? error.name : typeof error;
    console.log(`chatTurn: user ${ctx.user.id}, deployment ${DEPLOYMENT}, failed with ${kind}`);
    throw new UserThrownError(`The assistant failed (${kind}).`);
  }

  const usage = response.usage;
  const input = usage.input_tokens + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
  console.log(
    `chatTurn: user ${ctx.user.id}, deployment ${DEPLOYMENT}, input tokens ${input}, ` +
      `output tokens ${usage.output_tokens}, duration ${Date.now() - started} ms`,
  );
  return { stopReason: response.stop_reason ?? 'end_turn', content: JSON.stringify(response.content) };
}, []);
