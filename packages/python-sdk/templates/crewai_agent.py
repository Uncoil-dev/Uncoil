# Install: pip install uncoil-sdk crewai
# Keys: set UNCOIL_API_KEY and OPENAI_API_KEY
# Run: python crewai_agent.py

from crewai import Agent, Crew, LLM, Task
import uncoil

# UNCOIL_API_KEY is read from the environment.
# init() traces the model calls CrewAI makes under the hood.
uncoil.init()

researcher = Agent(
    role="Researcher",
    goal="Answer questions in one short paragraph",
    backstory="You explain topics plainly and stick to what you know.",
    llm=LLM(model="openai/gpt-4o-mini"),
    allow_delegation=False,
)
task = Task(
    description="Explain what tracing means for an AI agent.",
    expected_output="One short paragraph.",
    agent=researcher,
)
crew = Crew(agents=[researcher], tasks=[task])


@uncoil.trace_agent(name="crewai-agent")
def main():
    print(crew.kickoff())


main()
