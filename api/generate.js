// This file runs on Vercel's servers — users never see it.
// It holds your secret API key and calls Anthropic on behalf of the user.

export default async function handler(req, res) {
  // Only allow POST requests
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Get the brief and optional image from the user's browser
  const { brief, imageBase64, imageMediaType } = req.body;

  if (!brief) {
    return res.status(400).json({ error: 'No brief provided' });
  }

  // Your API key is stored safely in Vercel — never sent to the browser
  const apiKey = process.env.ANTHROPIC_API_KEY;

  if (!apiKey) {
    return res.status(500).json({ error: 'API key not configured on server' });
  }

  const SYSTEM = `You are an expert architect and construction document specialist.
Given a design brief, return a JSON checklist of construction documents the architect needs to prepare.

Return ONLY valid JSON — no markdown, no explanation. Format:
{
  "projectType": "short label e.g. Residential / Commercial / Mixed-Use",
  "categories": [
    {
      "name": "Category Name",
      "items": [
        {
          "label": "Document name",
          "note": "brief note on what this covers (1 sentence)",
          "priority": "high" | "medium" | "low"
        }
      ]
    }
  ]
}

Include 6-7 categories covering: Site & Survey, Architectural Drawings, Structural, Services (MEP), Specifications, Regulatory/Planning, Landscape, and any project-specific categories. Each category should have 4-6 items. Keep notes concise (under 12 words each). Tailor items to the specific project described.`;

  // Detect actual image format from the first bytes of the base64 data
  // This is the ground truth — overrides whatever the client claims
  function detectMediaType(base64) {
    const bytes = Buffer.from(base64.slice(0, 16), 'base64');
    if (bytes[0] === 0xFF && bytes[1] === 0xD8) return 'image/jpeg';
    if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'image/png';
    if (bytes[0] === 0x47 && bytes[1] === 0x49) return 'image/gif';
    if (bytes[0] === 0x52 && bytes[4] === 0x57) return 'image/webp';
    return 'image/jpeg'; // safe default
  }

  // Build the message content (text only, or text + image)
  const userContent = imageBase64
    ? [
        { type: "image", source: { type: "base64", media_type: detectMediaType(imageBase64), data: imageBase64 } },
        { type: "text", text: `Design brief:\n${brief}` }
      ]
    : [{ type: "text", text: `Design brief:\n${brief}` }];

  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: "claude-opus-4-5",
        max_tokens: 4096,
        system: SYSTEM,
        messages: [{ role: "user", content: userContent }]
      })
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      return res.status(500).json({ error: err.error?.message || 'Anthropic API error' });
    }

    const data = await response.json();
    const text = data.content[0].text.trim();
    const clean = text.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
    const checklist = JSON.parse(clean);

    return res.status(200).json(checklist);

  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
