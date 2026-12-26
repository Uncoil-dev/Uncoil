# Install: pip install uncoil-sdk agno openai
# Keys: set UNCOIL_API_KEY and OPENAI_API_KEY
# Run: python agno_agent.py

from agno.agent import Agent
from agno.models.openai import OpenAIChat
import uncoil

# UNCOIL_API_KEY is read from the environment.
# init() traces the model calls Agno makes through the OpenAI library.
uncoil.init()


def get_weather(city: str) -> str:
    """Look up the weather for a city."""
    return f"Sunny in {city}"


tools = uncoil.trace_tools({"get_weather": get_weather})

agent = Agent(
    # OpenAI needs reasoning_effort="none" when an agent has tools
    model=OpenAIChat(id="gpt-6-luna", reasoning_effort="none"),
    tools=[tools["get_weather"]],
    instructions="Answer in one sentence.",
)


@uncoil.trace_agent(name="agno-agent")
def main():
    print(agent.run("What is the weather in Oslo?").content)


main()
