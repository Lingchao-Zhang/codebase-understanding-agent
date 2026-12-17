import Anthropic from "@anthropic-ai/sdk"
import "dotenv/config"

export const createClaudeClient = () => {
    const claudeAPIKey = process.env.ANTHROPIC_API_KEY;

    if (!claudeAPIKey) {
        throw new Error("ANTHROPIC_API_KEY is not configured");
    }

    return new Anthropic({
        apiKey: claudeAPIKey
    });
};