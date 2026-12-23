"""A Pydantic AI agent with one tool and a typed result, traced in Uncoil.

pip install uncoil-sdk pydantic-ai
Set UNCOIL_API_KEY and OPENAI_API_KEY, then run this file.
"""
from pydantic import BaseModel
from pydantic_ai import Agent
import uncoil

# Records every model call the agent makes. UNCOIL_API_KEY is read from the environment.
uncoil.init()


class Weather(BaseModel):
    city: str
    summary: str


def get_weather(city: str) -> str:
    """Get the weather for a city."""
    return f"Sunny in {city}"


# trace_tools records the tool call as its own step inside the run.
agent = Agent(
    "openai:gpt-4o-mini",
    output_type=Weather,
    instructions="Use the tool, then answer with the typed result.",
    tools=[uncoil.trace_tools({"get_weather": get_weather})["get_weather"]],
)


@uncoil.trace_agent(name="weather-agent")
def main():
    result = agent.run_sync("What is the weather in Oslo?")
    print(result.output)


main()
