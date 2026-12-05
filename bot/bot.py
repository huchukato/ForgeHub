import difflib
import json
import os
import time
import urllib.request
from pathlib import Path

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
REPLY_COOLDOWN = 30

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
        if message.author.bot or message.channel.id != HELP_CHANNEL_ID:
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


bot.run(TOKEN)
