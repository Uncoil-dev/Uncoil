# Install: pip install uncoil-sdk openai fastapi uvicorn
# Keys: set UNCOIL_API_KEY and OPENAI_API_KEY
# Run: uvicorn fastapi_agent:app
# Try: curl "http://127.0.0.1:8000/weather?city=Oslo"

from contextlib import asynccontextmanager

from fastapi import FastAPI
from openai import OpenAI
import uncoil

client = OpenAI()
tools = uncoil.trace_tools({"get_weather": lambda city: f"Sunny in {city}"})


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Switch tracing on once at startup (UNCOIL_API_KEY is read from the environment).
    uncoil.init()
    yield
    # Send queued spans before the process exits.
    uncoil.flush()


app = FastAPI(lifespan=lifespan)


@uncoil.trace_agent(name="weather-agent")
def run_agent(city: str) -> str:
    weather = tools["get_weather"](city)
    reply = client.chat.completions.create(
        model="gpt-4o-mini",
        messages=[{"role": "user", "content": f"Say this nicely: {weather}"}],
    )
    return reply.choices[0].message.content


# A plain def endpoint runs in FastAPI's thread pool, so the blocking OpenAI call does not stall the server.
@app.get("/weather")
def weather(city: str = "Oslo"):
    return {"reply": run_agent(city)}
