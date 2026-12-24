# Install: pip install uncoil-sdk mistralai
# Keys: set UNCOIL_API_KEY and MISTRAL_API_KEY
# Run: python mistral_agent.py

import os

from mistralai.client import Mistral
import uncoil

# UNCOIL_API_KEY is read from the environment.
uncoil.init()
mistral = Mistral(api_key=os.environ["MISTRAL_API_KEY"])


@uncoil.trace_agent(name="mistral-agent")
def main():
    messages = [{"role": "user", "content": "Say hello in one short sentence."}]
    # Mistral is not recorded automatically, so record the call by hand.
    with uncoil.span("mistral-chat", type="llm", input=messages) as step:
        response = mistral.chat.complete(model="mistral-large-latest", messages=messages)
        text = response.choices[0].message.content
        step.set(
            model="mistral-large-latest",
            input_tokens=response.usage.prompt_tokens,
            output_tokens=response.usage.completion_tokens,
        )
        step.set_output(text)
    print(text)


main()
