# Install: pip install "uncoil-sdk[anthropic]"
# Keys: set UNCOIL_API_KEY and ANTHROPIC_API_KEY
# Run: python anthropic_agent.py

from anthropic import Anthropic
import uncoil

client = uncoil.wrap_anthropic(Anthropic())
tools = uncoil.trace_tools({"get_weather": lambda city: f"Sunny in {city}"})


@uncoil.trace_agent(name="weather-agent")
def main():
    weather = tools["get_weather"]("Oslo")
    reply = client.messages.create(
        model="claude-haiku-5-5",
        max_tokens=2000,
        messages=[{"role": "user", "content": f"Say this nicely: {weather}"}],
    )
    # The model may think first, so print only the text blocks.
    print("".join(block.text for block in reply.content if block.type == "text"))


main()
