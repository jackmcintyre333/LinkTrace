/**
 * Preset follow-up messages for the "Draft a message" card.
 *
 * Placeholders (the whole supported set):
 *   {{firstName}} — the person's first name; falls back to "there" ("Hi there,").
 *   {{company}}   — the person's company; falls back to "your company".
 *   {{myName}}    — the sender's name; left as "[Your name]" so it's obvious to fill in.
 *
 * Templates only use {{firstName}} in the greeting and {{company}} after "at",
 * so the fallbacks still read naturally. Square-bracket text like
 * "[event name]" is for the user to replace by hand.
 */

export interface MessageTemplate {
  id: string;
  name: string;
  category: string;
  subject: string;
  body: string;
}

export interface TemplateVars {
  firstName?: string | null;
  lastName?: string | null;
  company?: string | null;
  jobTitle?: string | null;
  myName?: string | null;
}

export const MY_NAME_FALLBACK = "[Your name]";

export const MESSAGE_TEMPLATES: MessageTemplate[] = [
  {
    id: "long-time-catch-up",
    name: "Catching up after a long time",
    category: "Reconnect",
    subject: "It's been too long — catching up",
    body: `Hi {{firstName}},

I hope this note finds you well. I was thinking back on some of the people who have made a real difference in my working life, and you came to mind almost immediately. It has been far too long since we last spoke, and I wanted to reach out rather than let even more time slip by.

A lot has happened on my side since we last caught up. [Share one or two sentences about what you have been working on, a project you are proud of, or a change in your life.] Through all of it, I have often remembered the conversations we used to have and the perspective you brought to them.

I would love to hear what you have been up to. How are things going at {{company}}? Are you still working on the kinds of problems you used to talk about with such enthusiasm, or has your focus shifted? I am genuinely curious about what has been keeping you busy and what you are excited about at the moment.

If you are open to it, it would be great to find a time to properly reconnect. A quick video call or a coffee would be wonderful, whichever is easier for you. I am fairly flexible over the next few weeks, so please suggest whatever suits your schedule best, and I will make it work.

Either way, I hope life is treating you well, and I am glad to be back in touch. Thank you for being someone I still think of fondly after all this time.

Warm regards,
{{myName}}`,
  },
  {
    id: "after-event",
    name: "After meeting at a conference or event",
    category: "Reconnect",
    subject: "Great meeting you at [event name]",
    body: `Hi {{firstName}},

It was a real pleasure meeting you at [event name] last week. Out of all the conversations I had over those few days, ours was one of the ones I kept thinking about on the way home, so I wanted to follow up while it was still fresh.

I especially enjoyed hearing about the work you are doing at {{company}}. [Mention a specific detail from your conversation, such as a project, a challenge, or an idea they shared.] It struck me as a thoughtful approach, and it connected with some of the things I have been wrestling with in my own role.

Events like that can be a bit of a whirlwind, and it is easy for good conversations to get lost once everyone returns to their inboxes. I would hate for that to happen here. If you are open to it, I would love to continue the discussion over a short call or a coffee in the coming weeks. I would be glad to share more about what I am working on, and I would really value hearing more of your perspective.

In the meantime, I have connected with you on LinkedIn so that we can stay in touch. If there is ever anything I can help with, whether that is an introduction, a resource, or simply a second pair of eyes on an idea, please do not hesitate to ask.

Thanks again for a great conversation. I hope the rest of the event was as worthwhile for you as it was for me, and I look forward to staying in touch.

Best wishes,
{{myName}}`,
  },
  {
    id: "after-coffee",
    name: "After a coffee chat",
    category: "Reconnect",
    subject: "Thanks for the coffee and conversation",
    body: `Hi {{firstName}},

Thank you so much for taking the time to meet for coffee. I know how full your calendar must be, and I really appreciated you making room for our conversation. I left feeling energised and with a much clearer sense of a few things I had been turning over in my mind.

I particularly valued what you said about [mention a specific point or piece of advice from the conversation]. It gave me a new way of thinking about the situation, and I have already started putting it into practice. Hearing how you approached similar decisions earlier in your career was genuinely helpful and reassuring.

It was also great to learn more about your work at {{company}}. The way you described [mention something about their team, project, or goals] made it clear how much thought and care goes into it, and I would love to keep hearing how it develops over the coming months.

As promised, I will [mention any follow-up you committed to, such as sending a link, making an introduction, or sharing a document]. I will get that over to you by the end of the week. And if there is anything at all I can do in return, please let me know. I would be very happy to help however I can.

I hope we can make this a regular thing. Perhaps we could catch up again in a couple of months, once a few of the things we talked about have had time to take shape. Thanks again for your generosity and your time.

All the best,
{{myName}}`,
  },
  {
    id: "thanks-for-advice",
    name: "Thank you for your advice",
    category: "Thank you",
    subject: "Thank you for your advice",
    body: `Hi {{firstName}},

I wanted to send a proper thank you for the advice you shared with me recently. It meant a great deal that you took the time to listen so carefully and to offer such honest, practical guidance. Conversations like that are rare, and I do not take them for granted.

Your suggestion to [describe the specific advice they gave] has stayed with me. At the time I was feeling fairly stuck, and you helped me see the situation from an angle I had not considered. Since we spoke, I have [describe an action you took because of their advice], and I am already seeing a difference. It feels good to be moving forward again with a clearer plan.

What struck me most was how generous you were with your experience. You could easily have given me a quick answer, but instead you shared the reasoning behind it, including the things that had not gone perfectly for you. That made the advice far more useful, and it is something I hope to pass on to others when I have the chance.

I know your work at {{company}} keeps you incredibly busy, so I am especially grateful that you made time for me. If there is ever anything I can do to return the favour, whether that is sharing an article, making an introduction, or lending a hand on a project, please do not hesitate to ask.

I will keep you posted on how things progress. Thank you again for your kindness and your wisdom.

With gratitude,
{{myName}}`,
  },
  {
    id: "congrats-new-role",
    name: "Congratulations on a new role",
    category: "Congratulations",
    subject: "Congratulations on the new role!",
    body: `Hi {{firstName}},

I just saw the news about your new role at {{company}}, and I wanted to reach out to say a huge congratulations. What an exciting step. From everything I know about you and your work, they are very lucky to have you, and I have no doubt you will make a real impact there.

It has been great to watch your career develop over the time we have known each other. You have always combined real expertise with a genuine curiosity about people and problems, and it is wonderful to see that recognised. I imagine this move must feel like the result of a lot of hard work, and you deserve to enjoy the moment.

I know the first few months in a new position can be a whirlwind of learning names, understanding how things work, and figuring out where you can make the biggest difference. I hope you are finding it energising rather than overwhelming, and that the team is making you feel welcome.

If there is anything I can do to help as you settle in, please let me know. I would be very happy to introduce you to people I know in the space, share any resources that might be useful, or simply be a sounding board when you want to think something through with someone outside the organisation.

Once things calm down a little, I would love to catch up and hear what drew you to the role and what you are most excited to work on. In the meantime, congratulations again, and best of luck with this new chapter.

Warmly,
{{myName}}`,
  },
  {
    id: "congrats-milestone",
    name: "Congratulations on a promotion or work anniversary",
    category: "Congratulations",
    subject: "Congratulations on the milestone",
    body: `Hi {{firstName}},

I noticed that you recently reached a milestone at {{company}}, and I could not let it pass without saying congratulations. Whether it is a promotion or another year of great work, it is a moment worth celebrating, and I hope you are taking a little time to enjoy it.

Milestones like this are a good reminder of how much effort goes on behind the scenes. Every project delivered, every difficult conversation handled well, and every colleague supported along the way adds up. From what I have seen of your work, you bring real care and consistency to everything you do, and it is fantastic to see that recognised.

It has also been a pleasure to watch your journey over the time we have known each other. I remember when we first spoke about [mention an early conversation, project, or goal], and it is inspiring to see how far you have come since then. You make it look easy, though I suspect it has taken a great deal of dedication.

I would love to hear what this next stage looks like for you. Are there new responsibilities or projects you are particularly excited about? If you ever want to talk through ideas, or if there is anyone in my network who might be helpful to know as you take on more, I would be glad to make an introduction.

Perhaps we could find time for a coffee or a quick call in the coming weeks to celebrate properly and catch up. Congratulations again on a well-deserved achievement.

Best wishes,
{{myName}}`,
  },
  {
    id: "share-article",
    name: "Sharing a relevant article",
    category: "Share",
    subject: "Thought you might find this interesting",
    body: `Hi {{firstName}},

I came across an article this week that immediately made me think of you, and I wanted to pass it along. It is called [article title], and you can find it here: [link]. Given our last conversation, I thought it might be right up your street.

The piece explores [one or two sentences summarising the main idea of the article]. What caught my attention in particular was the section on [mention a specific point or finding], which seemed closely related to the work you have been doing at {{company}}. I would be really curious to hear whether it matches your own experience, or whether you see things differently from where you sit.

I have found myself thinking about it quite a bit since I read it. It challenged a few of my own assumptions, especially around [mention something it made you reconsider], and it has prompted some interesting discussions with my colleagues. I suspect you will have a sharper take on it than I do, so I would genuinely welcome your thoughts.

Of course, there is absolutely no pressure to read it or reply if your schedule is packed. I simply know how easy it is to miss good writing in the flood of everything that crosses our screens, and this one felt worth sharing.

If it does spark any ideas, I would love to catch up over a call or coffee sometime soon and hear what you are working on these days. I hope all is well with you, and that the rest of your week goes smoothly.

Best,
{{myName}}`,
  },
  {
    id: "informational-interview",
    name: "Asking for an informational interview",
    category: "Ask",
    subject: "Would you be open to a short conversation?",
    body: `Hi {{firstName}},

I hope you are doing well. I am reaching out because I have been exploring a move toward [field, role, or industry], and your experience at {{company}} is exactly the kind of path I am hoping to learn more about. I would be very grateful for the chance to hear your perspective.

To give you a little context, I currently [one or two sentences about your current role and background]. Over the past few months, I have become increasingly interested in [the area you want to explore], and I have been doing my best to learn through reading, courses, and conversations. Still, there is no substitute for hearing directly from someone who is doing the work every day.

Would you be open to a twenty-minute call sometime in the next few weeks? I would love to ask a few questions about how you got started, what a typical week looks like for you, which skills have mattered most, and what you wish you had known earlier. I promise to come prepared, respect your time, and keep things brief.

I completely understand if your schedule does not allow for it right now. Even a short reply pointing me toward a resource or another person worth speaking to would be enormously helpful.

If a conversation does work for you, I am happy to fit around whatever times are most convenient, early mornings and late afternoons included. And if there is ever anything I can help you with in return, please just let me know.

Thank you so much for considering it.

Kind regards,
{{myName}}`,
  },
  {
    id: "ask-introduction",
    name: "Asking for an introduction",
    category: "Ask",
    subject: "Would you be comfortable making an introduction?",
    body: `Hi {{firstName}},

I hope things are going well for you. I wanted to ask a small favour, and please feel free to say no if it is not a good fit or the timing is not right.

I noticed that you are connected with [person's name], who works as [their role] at [their company]. I have been following their work on [topic or project] for a while, and I think a conversation with them could be really valuable as I [describe your goal, such as exploring a career move, researching a project, or looking for a partner].

Would you be comfortable making a brief introduction? To make it as easy as possible, I have written a short blurb you could forward or adapt: [Your name] is [one sentence about who you are and what you do], and would love to hear your perspective on [specific topic]. They are hoping for a fifteen-minute call at whatever time suits you.

I completely understand that introductions spend a little of your own goodwill, so I want to reassure you that I will be respectful of their time, come well prepared, and keep you in the loop about how it goes. If you do not know them well enough to feel comfortable, that is absolutely fine, and I really appreciate you considering it either way.

On a separate note, I would love to hear how things are going at {{company}}. It has been a while since we properly caught up. And as always, if I can return the favour with an introduction of my own or anything else, just say the word.

Many thanks,
{{myName}}`,
  },
  {
    id: "offer-help",
    name: "Offering help",
    category: "Share",
    subject: "Anything I can help with?",
    body: `Hi {{firstName}},

I hope you are doing well. I have been thinking about our last conversation and the things you mentioned you were working on at {{company}}, and I wanted to reach out with a simple offer: if there is anything I can do to help, I would genuinely be glad to.

You have been generous with your time and ideas whenever we have spoken, and I would like to return some of that. Over the past while I have built up some experience with [describe a relevant skill, area of expertise, or set of contacts], and it occurred to me that it might be useful for some of the challenges you described.

For example, I would be happy to [offer one or two concrete ways you could help, such as reviewing a plan, introducing them to someone, sharing a template, or talking through a decision]. These are only suggestions, of course. You know far better than I do where a hand would make the biggest difference, so please tell me if there is something else that would be more useful.

There are no strings attached and no expectations in return. I know how valuable it can be to have someone outside your organisation to think things through with, and I would be pleased to play that role whenever it helps.

If nothing comes to mind right now, that is completely fine. Please just keep the offer in your back pocket for whenever it might be handy. In the meantime, I hope your projects are going well, and I would love to catch up properly sometime soon.

Best wishes,
{{myName}}`,
  },
  {
    id: "job-search-update",
    name: "Job search update",
    category: "Update",
    subject: "A quick update on my job search",
    body: `Hi {{firstName}},

I hope all is well with you. You were kind enough to offer your support when I started looking for my next role, so I wanted to share a quick update on how things are going and let you know how much I have appreciated your encouragement along the way.

Since we last spoke, I have been focusing my search on [type of role] positions in [industry or type of organisation]. I have had some promising conversations, including [mention a notable interview, company, or milestone], and I am learning a lot about what I am looking for in my next team. The process has been a good opportunity to reflect on the kind of work that energises me most.

The roles that interest me most involve [describe the responsibilities, problems, or environment you are drawn to]. I am particularly keen on organisations that [describe qualities you value, such as a strong mission, a collaborative culture, or room to grow]. If anything along those lines crosses your path, or if someone in your network comes to mind who would be worth speaking with, I would be very grateful for a pointer.

I also know that things at {{company}} keep you busy, so please do not feel any pressure. Simply knowing that you are in my corner has meant a great deal, and your earlier advice has already shaped how I am approaching my search.

I will keep you posted as things develop, and I hope to have some good news to share soon. In the meantime, I would love to hear how you are doing.

Thank you again,
{{myName}}`,
  },
  {
    id: "after-they-helped",
    name: "Checking in after they helped you",
    category: "Thank you",
    subject: "An update, and another thank you",
    body: `Hi {{firstName}},

I wanted to circle back and let you know how things turned out after you helped me with [describe what they helped with, such as an introduction, feedback, or advice]. I often think people who help others rarely get to hear the end of the story, and you deserve to know the difference you made.

Thanks in large part to your support, [describe the outcome, such as landing a role, finishing a project, closing a deal, or making a decision]. When we first spoke, I was unsure about the best way forward, and your input gave me both the clarity and the confidence I needed. The specific suggestion to [mention a detail] turned out to be the turning point.

I have been reflecting on how lucky I am to have people like you in my network. You did not have to take the time to help me, especially with everything you have going on at {{company}}, but you did so generously and without hesitation. It is something I will remember, and I hope to pay it forward to others in the same position.

If there is ever anything I can do for you, please do not hesitate to reach out. Whether it is an introduction, a fresh perspective on a problem, or help with a project, I would be genuinely glad to return the favour in any way I can.

I would also love to catch up properly when you have a moment. It would be great to hear what you have been working on lately. Thank you again, truly.

With appreciation,
{{myName}}`,
  },
  {
    id: "holiday-check-in",
    name: "Holiday or New Year check-in",
    category: "Reconnect",
    subject: "Warm wishes for the season",
    body: `Hi {{firstName}},

As the year draws to a close, I have been taking a little time to reflect on the people who made it better, and you were one of them. I wanted to send a quick note to wish you and your loved ones a restful holiday season and a happy, healthy new year.

Looking back, this year brought its fair share of surprises for most of us. On my side, [share a short highlight, such as a project you finished, something you learned, or a personal milestone]. Through the busy stretches, I was grateful for the conversations and support of people like you, which made the challenges feel a lot more manageable.

I hope the year has been good to you as well, and that your work at {{company}} has brought some moments you are proud of. I would love to hear what the highlights were for you, and what you are looking forward to in the year ahead. Are there any big plans, new projects, or goals you are excited about?

As we head into the new year, one of my intentions is to stay better connected with the people I value most, rather than only reaching out when something comes up. With that in mind, it would be lovely to catch up over coffee or a call sometime in the first few months, once everyone has settled back in.

Until then, I hope you get a proper chance to switch off, recharge, and enjoy the season. Thank you for being part of my year, and here is to an excellent one ahead.

Warmest wishes,
{{myName}}`,
  },
  {
    id: "career-change",
    name: "Reconnecting after a career change",
    category: "Update",
    subject: "Some news, and a hello",
    body: `Hi {{firstName}},

I hope you are keeping well. It has been a little while since we were last in touch, and I wanted to reach out to share some news: I have recently made a career change, moving from [previous field or role] into [new field or role]. It has been a big step, and I have been thinking about the people whose example helped me take it.

The decision came after a lot of reflection about the work that gives me the most energy. [Share a sentence or two about why you made the change and what drew you to the new path.] The transition has been both exciting and humbling, with plenty to learn, but I am feeling more motivated than I have in years.

Our past conversations have been on my mind throughout. You always encouraged me to [mention something they encouraged, such as trusting my instincts or developing a particular skill], and that advice has proven more valuable than you probably realise. I wanted you to know that it played a part in getting me here.

I would really love to hear what you have been up to as well. How are things at {{company}}? If you are open to it, I would also value your perspective on the new direction I have taken, since I suspect there is overlap with your experience and I would appreciate any lessons you have learned along the way.

Would you be up for a quick call or a coffee in the coming weeks? I am happy to work around your schedule. Either way, it is good to be back in touch, and I hope all is well.

Best regards,
{{myName}}`,
  },
  {
    id: "after-interview",
    name: "Follow-up after an interview",
    category: "Thank you",
    subject: "Thank you for the conversation",
    body: `Hi {{firstName}},

Thank you very much for taking the time to speak with me about the [role title] position at {{company}}. I really enjoyed our conversation and came away even more excited about the opportunity and the team you described.

I particularly appreciated learning more about [mention a specific topic you discussed, such as a project, a team goal, or a challenge the team is facing]. It was helpful to hear how you think about it, and it reinforced my sense that this is a place where I could contribute meaningfully from early on. Your description of the team culture also resonated with me, especially the emphasis on [mention a value or practice they highlighted].

Reflecting on our discussion, I wanted to add one thought I did not have the chance to fully explain. [Briefly expand on an answer, share a relevant example, or connect your experience to something they mentioned.] I believe this experience would allow me to hit the ground running and support the priorities you outlined for the coming year.

Please let me know if there is any additional information I can provide, whether that is references, work samples, or more detail on any of my previous projects. I am happy to help make the next steps as easy as possible for you and the rest of the team.

Thank you again for your time and for such a thoughtful, open conversation. I look forward to hearing from you about the next stage of the process, and I hope the rest of your week goes well.

Kind regards,
{{myName}}`,
  },
  {
    id: "after-talk",
    name: "After a webinar or talk they gave",
    category: "Thank you",
    subject: "Really enjoyed your talk",
    body: `Hi {{firstName}},

I attended your recent talk on [topic] at [event or webinar name], and I wanted to reach out to say how much I enjoyed it. It was one of the most thoughtful and practical sessions I have seen in a long time, and I have been recommending it to colleagues ever since.

What stood out to me most was your point about [mention a specific idea, example, or framework from the talk]. It put words to something I had sensed for a while but had never quite been able to articulate. I especially appreciated how you grounded it in real examples from your work at {{company}}, which made the ideas feel immediately usable rather than purely theoretical.

Since the session, I have started applying some of what you shared to my own work on [describe a project or challenge]. It is early days, but the change in approach has already sparked some productive discussions with my team, and I am optimistic about where it will lead.

I had one question I did not get the chance to ask during the Q&A. [Ask a specific, thoughtful question related to the talk.] If you have a moment to share your thoughts, I would be very grateful, though I completely understand if you are inundated after the event.

Thank you again for putting so much care into the talk. Presenting takes real effort, and it clearly paid off. I would love to stay in touch and follow your work, and I hope our paths cross again soon.

Best wishes,
{{myName}}`,
  },
  {
    id: "propose-collaboration",
    name: "Proposing a collaboration",
    category: "Ask",
    subject: "An idea for working together",
    body: `Hi {{firstName}},

I hope you are well. I have been following the work you are doing at {{company}} with a lot of interest, and an idea has been forming that I wanted to share with you. I think there may be a good opportunity for us to work together, and I would love to hear what you think.

In short, I am proposing that we [describe the collaboration in one or two sentences, such as co-hosting an event, writing a joint piece, running a pilot, or partnering on a project]. My sense is that your strengths in [their area of expertise] and my experience with [your area of expertise] complement each other well, and that together we could create something neither of us would manage as easily alone.

A few reasons I am excited about this: [list one or two benefits, such as reaching a new audience, solving a shared problem, or learning from each other]. I have also been thinking about how to keep the commitment manageable for both of us, so this could start small and grow only if it is working well for everyone involved.

I realise this is arriving out of the blue, and you may have plenty on your plate already. If the timing is not right, or the idea does not quite fit, I would completely understand and would still value any feedback you might have on it.

If it does spark your interest, would you be open to a thirty-minute call in the next couple of weeks to explore it further? I am happy to send over a short outline beforehand so we can make the most of the time.

Looking forward to hearing your thoughts,
{{myName}}`,
  },
  {
    id: "alumni-reconnect",
    name: "Alumni reconnect",
    category: "Reconnect",
    subject: "Fellow alum saying hello",
    body: `Hi {{firstName}},

I hope this message finds you well. I came across your profile recently and noticed that we both studied at [school or programme name]. It is always a pleasure to find fellow alumni doing interesting work, so I wanted to reach out and say hello.

I graduated in [year] with a focus on [subject or programme], and since then I have been working in [your field or role]. Looking back, my time at [school] shaped a lot of how I think and work today, from [mention a class, professor, club, or tradition] to the friendships that have lasted well beyond graduation.

I was really interested to see the path you have taken since then, and in particular your work at {{company}}. It sounds like a fascinating place to be, and I would love to hear how your time at [school] influenced the direction you chose. I am always curious how others turned the same starting point into such different careers.

If you are open to it, it would be great to connect over a short call or a coffee sometime. I would enjoy swapping stories, hearing about what you are working on now, and learning from your experience. I am also happy to share anything from my own journey that might be useful to you or to anyone you know who is following a similar route.

Either way, it is nice to be in touch with someone from the same community. I hope all is going well, and I look forward to hopefully hearing from you.

Best regards,
{{myName}}`,
  },
];

/** Counts whitespace-separated words. */
export function wordCount(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** Substitutes the person's and sender's details, with fallbacks that read naturally. */
export function fillTemplate(template: MessageTemplate, vars: TemplateVars): { subject: string; body: string } {
  const values: Record<string, string> = {
    firstName: clean(vars.firstName) ?? "there",
    company: clean(vars.company) ?? "your company",
    myName: clean(vars.myName) ?? MY_NAME_FALLBACK,
  };
  const fill = (text: string) => text.replace(/\{\{(\w+)\}\}/g, (match, key: string) => values[key] ?? match);
  return { subject: fill(template.subject), body: fill(template.body) };
}
