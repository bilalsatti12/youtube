# YouTube Automation Agent

### Intelligent, Autonomous & Human-Controlled AI Content Creation Platform

![License](https://img.shields.io/badge/License-MIT-green.svg)
![Node.js](https://img.shields.io/badge/Node.js-18.17%2B-green.svg)
![AI Powered](https://img.shields.io/badge/AI-Powered-blue.svg)
![Open Source](https://img.shields.io/badge/Open-Source-orange.svg)
![Platform](https://img.shields.io/badge/Platform-Self--Hosted-purple.svg)

## Overview

YouTube Automation Agent is an open-source, AI-powered content creation and channel management platform designed to make professional video production accessible to independent creators, developers, startups, and small businesses.

The platform combines intelligent research, content strategy, scriptwriting, multimedia generation, video production, search optimization, publishing, audience engagement, and performance analytics into a unified automation ecosystem.

Its mission is to reduce the financial and technical barriers associated with professional content creation while maintaining human oversight, factual accuracy, creative originality, data privacy, and responsible AI usage.

Unlike traditional automation systems, YouTube Automation Agent is designed to learn from real audience behavior, historical performance, and approved content strategies.

Every video remains under human control before publication.

![Dashboard Overview](assets/screenshots/overview.png)

## Project Vision

Our vision is to build an accessible, intelligent, and sustainable open-source ecosystem where creators can use artificial intelligence to improve productivity without sacrificing content quality, originality, or editorial control.

The project aims to bridge the gap between expensive proprietary content automation platforms and affordable, customizable, self-hosted alternatives.

## Core Features

### 1. Autonomous AI Channel Operator

- Intelligent content strategy development.
- Audience and niche analysis.
- Competitor research.
- Trending topic discovery.
- Editorial planning.
- Automated content scheduling.
- Configurable channel objectives.
- Human-controlled publishing decisions.

### 2. Intelligent Research & Content Strategy

- Evidence-based topic research.
- Competitor content analysis.
- Audience interest identification.
- Content opportunity discovery.
- Research-backed storytelling.
- Source-linked creative decisions.
- Repetition avoidance.
- Configurable content pillars.

### 3. AI-Powered Script Generation

- Long-form video scripts.
- Short-form content scripts.
- Audience-focused storytelling.
- Configurable writing styles.
- Hook and narrative development.
- Brand voice customization.
- Source-based factual verification.
- Calls to action and metadata generation.

### 4. Multimedia & Video Production

- AI-generated narration.
- AI-generated images and visuals.
- Automated scene creation.
- Real MP4 video rendering.
- Local slideshow rendering.
- FFmpeg-powered video processing.
- Scene-level editing and regeneration.
- Configurable media providers.
- Budget-controlled AI video generation.
- Resumable production workflows.

### 5. SEO & Content Discoverability

- Video title generation.
- Description optimization.
- Keyword and tag generation.
- Search discoverability analysis.
- Thumbnail variant testing.
- Evidence-based content optimization.
- Advisory SEO quality checks.

### 6. Human-in-the-Loop Quality Control

Responsible automation is a fundamental principle of the platform.

Every video passes through a human-controlled review process before publication.

- Script review.
- Factual verification.
- Media rights confirmation.
- Video quality checks.
- Metadata review.
- Content approval.
- Scene regeneration.
- Manual publishing authorization.

Simulated or placeholder media cannot be approved for publication.

![Content Review](assets/screenshots/review.png)

### 7. Analytics & Intelligent Learning

The platform uses channel performance data to identify opportunities for improvement.

- YouTube Analytics integration.
- Audience retention analysis.
- Scene-level performance insights.
- Views and watch-time tracking.
- Subscriber growth monitoring.
- Engagement analysis.
- Revenue tracking where available.
- 24-hour and 7-day performance evaluation.
- Evidence-based optimization recommendations.
- Human-approved learning updates.

### 8. Controlled Growth Experiments

- Title variant testing.
- Thumbnail variant testing.
- Statistical evidence evaluation.
- Performance comparison.
- Controlled content optimization.
- Human-approved implementation of successful experiments.

### 9. Audience Engagement Studio

- YouTube comment synchronization.
- Audience feedback analysis.
- Frequently requested topic discovery.
- Comment categorization.
- Spam quarantine.
- AI-generated reply drafts.
- Human-approved comment responses.

### 10. Shorts Repurposing Studio

- Convert approved long-form videos into vertical Shorts drafts.
- Generate 9:16 video formats.
- Add burned-in captions.
- Reuse existing media assets.
- Reduce unnecessary generation costs.
- Maintain human approval before publishing.

## AI Provider Ecosystem

The platform supports multiple AI providers, allowing developers and creators to choose services based on their requirements, budget, and availability.

### Text & Reasoning Models

| Provider | Supported |
|---|---|
| OpenAI | Yes |
| Google Gemini | Yes |
| Anthropic Claude | Via OpenRouter |
| OpenRouter | Yes |
| DeepSeek | Yes |
| Kimi | Yes |
| MiMo | Yes |
| GLM | Yes |
| MiniMax | Yes |

### Voice & Narration

- ElevenLabs
- OpenAI
- Google Gemini

### Image Generation

- OpenAI
- Google Gemini

### Video Generation

- Seedance
- MiniMax H3
- Gemini Omni
- Kling
- Wan
- Local slideshow rendering

The modular provider architecture reduces dependency on a single AI ecosystem and gives users greater flexibility over production costs and workflows.

## System Architecture

The platform follows a modular, multi-stage content production architecture.

```text
Channel Objectives
        |
        v
Research & Competitor Analysis
        |
        v
Content Strategy & Planning
        |
        v
AI Script Generation
        |
        v
Narration & Visual Generation
        |
        v
Video Production & Rendering
        |
        v
Quality Control & Fact Review
        |
        v
Human Approval
        |
        v
YouTube Publishing
        |
        v
Analytics & Audience Feedback
        |
        v
Human-Approved Learning
        |
        v
Future Content Optimization
```

## Technology Stack

| Technology | Purpose |
|---|---|
| Node.js | Backend application |
| JavaScript | Core application logic |
| FFmpeg | Video rendering and processing |
| Playwright | Browser-based rendering |
| YouTube Data API v3 | Channel integration |
| YouTube Analytics API | Performance analysis |
| OAuth 2.0 | Secure authentication |
| Multiple AI APIs | Intelligent content generation |
| GitHub Actions | Continuous integration |

## Project Structure

```text
youtube/
├── agents/
├── assets/
├── config/
├── dashboard/
├── database/
├── docs/
├── examples/
├── integrations/
├── mcp/
├── reports/
├── schedules/
├── scripts/
├── utils/
├── index.js
├── setup.js
├── walkthrough.js
├── modern-auth.js
├── oauth-server.js
├── test.js
├── package.json
├── .env.example
├── CONTRIBUTING.md
├── CHANGELOG.md
├── LICENSE
└── README.md
```

## Getting Started

### Prerequisites

- Node.js 18.17 or newer.
- npm package manager.
- Git.
- Google account.
- YouTube API credentials.
- At least one supported AI provider API key.

### Installation

Clone the repository:

```bash
git clone https://github.com/bilalsatti12/youtube.git
```

Navigate to the project directory:

```bash
cd youtube
```

Install dependencies:

```bash
npm install
```

Install Chromium for browser-based rendering:

```bash
npx playwright install chromium
```

Run the interactive configuration walkthrough:

```bash
npm run walkthrough
```

Start the application:

```bash
npm start
```

Open the dashboard:

```text
http://localhost:3456
```

## YouTube API Configuration

1. Visit the Google Cloud Console.
2. Create a new Google Cloud project.
3. Enable YouTube Data API v3.
4. Enable YouTube Analytics API.
5. Configure the OAuth consent screen.
6. Create OAuth 2.0 Desktop Application credentials.
7. Download the credentials JSON file.
8. Save the file as:

```text
config/credentials.json
```

9. Add your Google account as a test user if the application is in testing mode.
10. Complete authentication through the application.

Google Cloud Console:

https://console.cloud.google.com/

## Production Readiness

Before activating autonomous workflows, users should run the production readiness verification from the dashboard.

The verification process checks:

- AI provider connectivity.
- YouTube account authorization.
- Text generation capabilities.
- Narration generation.
- Video rendering.
- Media decoding.
- Application configuration.

This process helps identify configuration issues before production begins.

## Automation Schedule

| Task | Default Schedule |
|---|---|
| Content generation | Daily at 06:00 |
| Publishing queue | Every 15 minutes |
| Analytics collection | Daily at 09:00 |
| Content optimization | Daily at 22:00 |
| Audience engagement synchronization | Every 4 hours |
| Weekly strategy review | Sunday at 08:00 |

Scheduling uses the server's local time and respects the platform's human approval requirements.

## Privacy & Security

The platform is designed around self-hosted operation and user-controlled infrastructure.

- Users manage their own API credentials.
- Channel data and generated media are stored locally by the application.
- Authentication uses OAuth 2.0.
- Publishing requires explicit human approval.
- External AI services receive data required for their configured operations.
- Users retain control over provider selection and production budgets.

API keys, authentication tokens, and private credentials should never be committed to a public repository.

## Responsible AI Principles

The project promotes responsible and transparent use of artificial intelligence.

Its design emphasizes:

- Human oversight.
- Factual accuracy.
- Content originality.
- Media rights and copyright awareness.
- Transparent performance measurement.
- Responsible automation.
- User privacy.
- Platform policy compliance.
- Evidence-based decision-making.

The platform is intended for legitimate content creation, not spam, deceptive publishing, artificial engagement, or unauthorized content reproduction.

## Project Reach & Ecosystem Impact

Professional content creation often requires multiple expensive tools, specialized technical knowledge, and considerable manual effort.

YouTube Automation Agent addresses this challenge by integrating research, AI generation, video production, quality assurance, publishing, and analytics into a unified open-source platform.

The project is intended to benefit:

- Independent content creators.
- Small businesses.
- Educational content producers.
- Developers building AI applications.
- Digital marketing teams.
- Open-source contributors.
- Researchers exploring autonomous AI workflows.
- Creators with limited financial resources.

The repository is currently in its early adoption stage. Its potential impact lies in reducing production barriers, encouraging responsible AI adoption, and providing a customizable alternative to proprietary content automation systems.

Future development will focus on improving reliability, accessibility, documentation, and community participation.

## Development Roadmap

### Phase 1 — Platform Reliability

- Improve application stability.
- Expand automated test coverage.
- Improve error handling.
- Strengthen provider integrations.
- Optimize video rendering performance.
- Improve installation and onboarding.

### Phase 2 — Advanced AI Intelligence

- Improve multi-agent collaboration.
- Expand research capabilities.
- Strengthen evidence-based reasoning.
- Improve audience understanding.
- Enhance content originality checks.
- Explore native Anthropic Claude integration.
- Improve long-term learning capabilities.

### Phase 3 — Content Quality & Optimization

- Improve thumbnail analysis.
- Enhance storytelling intelligence.
- Expand scene-level retention analysis.
- Improve content quality evaluation.
- Strengthen factual verification.
- Expand controlled growth experiments.

### Phase 4 — Security & Scalability

- Conduct comprehensive security reviews.
- Improve credential management.
- Optimize resource consumption.
- Explore multi-channel management.
- Improve deployment flexibility.
- Expand monitoring and recovery systems.

### Phase 5 — Open-Source Community Growth

- Improve contributor documentation.
- Publish verified production examples.
- Expand developer resources.
- Encourage community contributions.
- Establish transparent project milestones.
- Explore additional integrations.

## Documentation

- [Feature Guide](docs/features.md)
- [AI Provider Configuration](docs/providers.md)
- [API Reference](docs/api.md)
- [Troubleshooting Guide](docs/troubleshooting.md)
- [Contributing Guidelines](CONTRIBUTING.md)
- [Project Changelog](CHANGELOG.md)
- [Examples](examples/README.md)

## Testing

Run the automated test suite:

```bash
npm test
```

Run code quality checks:

```bash
npm run lint
```

Contributors are encouraged to verify their changes before submitting pull requests.

## Contributing

Open-source collaboration is welcome.

Developers can contribute through:

- Bug reports.
- Feature suggestions.
- Documentation improvements.
- Automated tests.
- Security improvements.
- AI provider integrations.
- Performance optimization.
- Accessibility improvements.

### Contribution Workflow

1. Fork the repository.
2. Create a feature branch.
3. Implement your changes.
4. Run tests and lint checks.
5. Commit your changes.
6. Submit a pull request.

Please review [CONTRIBUTING.md](CONTRIBUTING.md) before contributing.

## Project Status

This project is an evolving open-source development initiative.

Existing functionality provides a foundation for further research, experimentation, and improvement in autonomous AI-powered content production.

Community feedback, testing, and contributions are encouraged.

## Maintainer & Acknowledgments

**Repository Maintainer:** Bilal Khurshid

GitHub: https://github.com/bilalsatti12

**Original Upstream Project:** YouTube Automation Agent by darkzOGx.

Original repository:

https://github.com/darkzOGx/youtube-automation-agent

This repository builds upon the original MIT-licensed project. Full credit is retained for the original author and upstream contributors.

## License

This project is distributed under the MIT License.

See the [LICENSE](LICENSE) file for the complete license terms and original copyright notices.

## Disclaimer

This software is intended for legitimate and responsible content creation.

Users are responsible for complying with applicable laws, copyright requirements, AI provider terms, YouTube Terms of Service, and YouTube Community Guidelines.

The platform does not guarantee views, revenue, subscriber growth, monetization approval, or viral performance.

## Support the Project

If you find this project useful, consider supporting its development by:

- Starring the repository.
- Reporting bugs.
- Suggesting improvements.
- Contributing code.
- Improving documentation.
- Sharing verified use cases.

**GitHub Repository:**

https://github.com/bilalsatti12/youtube

---

**Building the future of accessible, responsible, and intelligent AI-powered content creation through open-source innovation.**
