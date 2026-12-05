# Install: pip install uncoil-sdk google-genai
# Keys: set UNCOIL_API_KEY and GEMINI_API_KEY
# Run: python google_genai_agent.py

from google import genai
import uncoil

client = uncoil.wrap_google_genai(genai.Client())
tools = uncoil.trace_tools({"get_weather": lambda city: f"Sunny in {city}"})


@uncoil.trace_agent(name="weather-agent")
def main():
    weather = tools["get_weather"]("Oslo")
    reply = client.models.generate_content(
        model="gemini-2.5-flash",
        contents=f"Say this nicely: {weather}",
    )
    print(reply.text)


main()
