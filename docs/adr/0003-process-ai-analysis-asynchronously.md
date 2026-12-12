# Process ticket analysis asynchronously

Persist tickets before requesting AI analysis, and run analysis asynchronously from the first release. This keeps ticket creation available when an AI provider is slow or unavailable, at the cost of pending and failed states and bounded retry handling.