import difflib
import json
import os
import re
import time
import urllib.request
from pathlib import Path

import aiohttp
import asyncio
import discord
import yaml
from discord import app_commands
from dotenv import load_dotenv

load_dotenv(Path(__file__).parent / ".env")

TOKEN = os.environ["DISCORD_TOKEN"]
HELP_CHANNEL_ID = int(os.environ["HELP_CHANNEL_ID"])
BUG_CHANNEL_ID = int(os.environ["BUG_CHANNEL_ID"])
GITHUB_REPO = os.environ.get("GITHUB_REPO", "huchukato/ForgeHub")
GUILD_ID = int(os.environ["GUILD_ID"])
LLM_API_KEY = os.environ.get("LLM_API_KEY", "")
LLM_URL = os.environ.get(
    "LLM_URL", "https://openrouter.ai/api/v1"
).rstrip("/")
LLM_MODEL = os.environ.get("LLM_MODEL", "openrouter/free")
REPLY_COOLDOWN = 30
ALERT_USER_ID = int(os.environ.get("ALERT_USER_ID", "0"))
WATCH_CHANNEL_IDS = {int(x) for x in os.environ.get("WATCH_CHANNEL_IDS", "").split(",") if x.strip()}

_readme_cache = None


FAQ_PATH = Path(__file__).parent / "faq.yaml"


def load_faq():
    with FAQ_PATH.open() as f:
        return yaml.safe_load(f) or []


def match_faq(text):
    text = text.lower()
    best, best_score = None, 0
    for entry in load_faq():
        score = sum(1 for kw in entry["keywords"] if kw in text)
        if score == 0:
            ratio = difflib.SequenceMatcher(
                None, text, " ".join(entry["keywords"])
            ).ratio()
            score = ratio if ratio > 0.6 else 0
        if score > best_score:
            best, best_score = entry, score
    return best


def github_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": "forgehub-bot"})
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.load(r)


class ForgeHubBot(discord.Client):
    def __init__(self):
        intents = discord.Intents.default()
        intents.message_content = True
        super().__init__(intents=intents)
        self.tree = app_commands.CommandTree(self)
        self.started_at = time.time()
        self.cooldowns = {}

    async def setup_hook(self):
        guild = discord.Object(id=GUILD_ID)
        self.tree.copy_global_to(guild=guild)
        await self.tree.sync(guild=guild)

    async def on_ready(self):
        print(f"ForgeHub bot online as {self.user} in {len(self.guilds)} guild(s)")

    async def on_message(self, message):
        if message.author.bot:
            return
        if message.channel.id in WATCH_CHANNEL_IDS and ALERT_USER_ID:
            try:
                user = self.get_user(ALERT_USER_ID) or await self.fetch_user(ALERT_USER_ID)
                await user.send(
                    f"📨 **#{message.channel.name}** — {message.author.display_name}:\n"
                    f"{message.content[:800]}\n{message.jump_url}"
                )
            except Exception as e:
                print(f"alert DM failed: {e}")
        if message.channel.id != HELP_CHANNEL_ID:
            return
        now = time.time()
        last = self.cooldowns.get(message.author.id, 0)
        if now - last < REPLY_COOLDOWN:
            return
        entry = match_faq(message.content)
        self.cooldowns[message.author.id] = now
        if entry:
            await message.reply(entry["answer"], mention_author=False)
        else:
            await message.reply(
                "No canned answer for that — a human will get back to you. "
                "If it's a bug, post in <#%d>." % BUG_CHANNEL_ID,
                mention_author=False,
            )


bot = ForgeHubBot()


@bot.tree.command(name="release", description="Latest ForgeHub release")
async def release(interaction: discord.Interaction):
    await interaction.response.defer()
    try:
        rel = github_json(
            f"https://api.github.com/repos/{GITHUB_REPO}/releases/latest"
        )
        downloads = sum(a.get("download_count", 0) for a in rel.get("assets", []))
        embed = discord.Embed(
            title=f"ForgeHub {rel['tag_name']}",
            url=rel["html_url"],
            description=(rel.get("body") or "")[:1500] or "No notes.",
            color=0x7C5CFF,
        )
        embed.add_field(name="Published", value=rel["published_at"][:10], inline=True)
        embed.add_field(name="Download", value=str(downloads), inline=True)
        embed.add_field(
            name="Asset", value=str(len(rel.get("assets", []))), inline=True
        )
        await interaction.followup.send(embed=embed)
    except Exception as e:
        await interaction.followup.send(f"GitHub API error: {e}")


@bot.tree.command(name="faq", description="Search the ForgeHub FAQ")
@app_commands.describe(domanda="What do you want to know?")
async def faq(interaction: discord.Interaction, domanda: str):
    entry = match_faq(domanda)
    if entry:
        await interaction.response.send_message(entry["answer"])
    else:
        await interaction.response.send_message(
            "No FAQ entry matches. Ask in this channel or file a report in "
            f"<#{BUG_CHANNEL_ID}>.",
            ephemeral=True,
        )


@bot.tree.command(name="status", description="Bot status")
async def status(interaction: discord.Interaction):
    uptime = int(time.time() - bot.started_at)
    h, m = divmod(uptime // 60, 60)
    embed = discord.Embed(title="ForgeHub Bot", color=0x34D399)
    embed.add_field(name="Uptime", value=f"{h}h {m}m", inline=True)
    embed.add_field(
        name="Latency", value=f"{round(bot.latency * 1000)}ms", inline=True
    )
    embed.add_field(
        name="Membri",
        value=str(interaction.guild.member_count),
        inline=True,
    )
    await interaction.response.send_message(embed=embed)


async def get_readme():
    global _readme_cache
    if _readme_cache is None:
        try:
            req = urllib.request.Request(
                f"https://raw.githubusercontent.com/{GITHUB_REPO}/main/README.md",
                headers={"User-Agent": "forgehub-bot"},
            )
            _readme_cache = urllib.request.urlopen(req, timeout=10).read().decode()
        except Exception:
            _readme_cache = ""
    return _readme_cache


@bot.tree.command(name="ask", description="Ask the ForgeHub assistant anything")
@app_commands.describe(question="Your question about ForgeHub")
async def ask(interaction: discord.Interaction, question: str):
    if not LLM_API_KEY:
        await interaction.response.send_message(
            "Assistant not configured (missing LLM_API_KEY).", ephemeral=True
        )
        return
    await interaction.response.defer()
    readme = await get_readme()
    faq_text = FAQ_PATH.read_text()
    system = (
        "You are ForgeBot, the support assistant for ForgeHub — a desktop app that "
        "orchestrates ComfyUI workflows on Runpod Serverless endpoints. Answer "
        "briefly and concretely using the context below. If the answer is not "
        "there, say so honestly and point to #bug-reports. You are fully "
        "multilingual: always reply in the same language the user writes in, "
        "whatever it is.\n\n## FAQ\n" + faq_text +
        "\n\n## README\n" + readme[:12000]
    )
    payload = {
        "model": LLM_MODEL,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": question},
        ],
        "max_tokens": 2048,
        "temperature": 0.4,
    }
    data, last_err = None, None
    try:
        async with aiohttp.ClientSession() as session:
            for attempt in range(3):
                try:
                    async with session.post(
                        f"{LLM_URL}/chat/completions",
                        json=payload,
                        headers={"Authorization": f"Bearer {LLM_API_KEY}"},
                        timeout=aiohttp.ClientTimeout(total=90),
                    ) as r:
                        data = await r.json()
                    if "choices" not in data:
                        raise RuntimeError(str(data)[:200])
                    break
                except Exception as e:
                    last_err = e
                    data = None
                    await asyncio.sleep(2 * (attempt + 1))
        if not data:
            raise RuntimeError(f"LLM upstream failed ({last_err})")
        answer = re.sub(r"<think>.*?</think>", "",
                        data["choices"][0]["message"]["content"] or "",
                        flags=re.DOTALL).strip() or "*(empty answer)*"
        cost = (data.get("usage") or {}).get("cost")
        footer = data.get("model") or LLM_MODEL
        if isinstance(cost, (int, float)):
            footer += f" · ${cost:.4f}"
        embed = discord.Embed(
            description=answer[:4000],
            color=0x7C5CFF,
        )
        embed.set_footer(text=footer)
        await interaction.followup.send(embed=embed)
    except Exception as e:
        await interaction.followup.send(f"Assistant error: {e}")


bot.run(TOKEN)
