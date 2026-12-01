import httpx

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"


async def send_push_notification(tokens: list[str], title: str, body: str):
    print(f"[push] title={title!r}, body={body!r} tokens={tokens}")
    if not tokens:
        return

    messages = [{"to": token, "title": title, "body": body} for token in tokens]

    async with httpx.AsyncClient() as client:
        response = await client.post(
            EXPO_PUSH_URL,
            json=messages,
            headers={"Accept": "application/json", "Content-Type": "application/json"},
            timeout=10.0,
        )
        response.raise_for_status()
        return response.json()