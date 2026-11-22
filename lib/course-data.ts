import type { AssistancePolicy, CourseDocument } from "./course-types";

// These short notes were written for this prototype. They are not Stanford
// course materials, official course guidance, or excerpts from an assignment.
const sampleDate = "2026-11-13";

export const demoDocuments: CourseDocument[] = [
  {
    id: "demo-search",
    title: "Search problems & uniform-cost search",
    topic: "Search",
    kind: "notes",
    approved: true,
    origin: "sample",
    updatedAt: sampleDate,
    content: `Original demo notes for CourseMentor AI; not official course material.

A search problem specifies a start state, available actions, successor states, a goal test, and action costs. A state should contain the information needed to determine future actions and costs. A path is a sequence of actions; its cost is the sum of its action costs.

Uniform-cost search (UCS) expands a frontier state with the smallest cost so far, g(n). With nonnegative action costs, a finite search space, and correct handling of cheaper paths to previously reached states, UCS returns a least-cost path when a goal is removed from the priority queue. Finding a goal while generating successors is not the same stopping condition.

For an original practice example, imagine a small map where each edge is a travel cost. First identify the current location as the state, neighboring locations as successors, and the destination as the goal. A path with fewer edges can still cost more than a longer path.`,
  },
  {
    id: "demo-astar",
    title: "A* search & heuristic estimates",
    topic: "A* search",
    kind: "notes",
    approved: true,
    origin: "sample",
    updatedAt: sampleDate,
    content: `Original demo notes for CourseMentor AI; not official course material.

A* search orders its frontier by f(n) = g(n) + h(n). The quantity g(n) is the cost of the path already found to state n; h(n) estimates the remaining cost to a goal. Uniform-cost search is the special case of A* with h(n) = 0 for every state. A useful heuristic can guide search toward promising states without changing the underlying path-cost objective.

An admissible heuristic never overestimates the true least remaining cost. A consistent heuristic satisfies h(n) <= c(n, n') + h(n') for every transition, with h(goal) = 0. Under the usual nonnegative-cost assumptions, consistency supports graph search that closes a state when it is expanded. An admissible but inconsistent heuristic can require reopening states when a cheaper path is found.

For an original practice example, compare two frontier states using their separate g and h values before adding them. The state with the smaller heuristic alone need not have the smaller f value.`,
  },
  {
    id: "demo-mdp",
    title: "MDPs & the Bellman equation",
    topic: "Markov decision processes",
    kind: "notes",
    approved: true,
    origin: "sample",
    updatedAt: sampleDate,
    content: `Original demo notes for CourseMentor AI; not official course material.

A Markov decision process (MDP) describes states, actions, transition probabilities, and rewards. A policy chooses an action in each state. The Markov assumption says the next-state distribution depends on the current state and action, rather than on the full preceding history.

For a discounted MDP, the Bellman optimality equation is V*(s) = max_a sum_s' P(s' | s, a) [R(s, a, s') + gamma V*(s')]. Here P is a transition probability, R is an immediate reward, and gamma is the discount factor with 0 <= gamma < 1. For each action, compute expected immediate reward plus discounted future value; then choose the largest action value.

Value iteration repeatedly applies the Bellman update to current value estimates. For finite state and action spaces, bounded rewards, and a discount factor below one, these updates converge to the optimal value function. A policy can then choose an action maximizing the same expected return.`,
  },
  {
    id: "demo-rl",
    title: "Reinforcement learning & Q-learning",
    topic: "Reinforcement learning",
    kind: "notes",
    approved: true,
    origin: "sample",
    updatedAt: sampleDate,
    content: `Original demo notes for CourseMentor AI; not official course material.

Reinforcement learning (RL) uses experience from interactions to improve decisions. Unlike planning with a known transition model, an agent may need to learn from observed states, actions, rewards, and next states. Exploration gathers information about actions; exploitation selects actions that currently appear valuable.

The Q-learning update is Q(s, a) <- Q(s, a) + alpha [r + gamma max_a' Q(s', a') - Q(s, a)]. The bracketed term is a temporal-difference error: a sampled target minus the current estimate. Alpha is the learning rate. When s' is terminal, the future-value term is zero.

An epsilon-greedy policy usually selects a current best action and sometimes explores a randomly chosen action. The exploration setting affects the data the learner observes. A high reward in one episode alone does not establish that a learned policy is consistently good.`,
  },
  {
    id: "demo-bayes",
    title: "Bayesian inference & evidence",
    topic: "Probability and Bayes",
    kind: "reference",
    approved: true,
    origin: "sample",
    updatedAt: sampleDate,
    content: `Original demo notes for CourseMentor AI; not official course material.

Bayes' rule relates conditional probabilities: P(H | E) = P(E | H) P(H) / P(E), when P(E) > 0. H represents a hypothesis and E represents observed evidence. The prior P(H) is updated using the likelihood P(E | H) to obtain the posterior P(H | E). The denominator normalizes the posterior.

A Bayesian network represents a joint distribution as a product of conditional probabilities, one for each variable given its parents in a directed acyclic graph. Inference asks about unobserved variables after conditioning on evidence. Summing out a hidden variable removes it from the expression while preserving its contribution to the desired marginal.

For an original practice example involving a noisy sensor, distinguish the probability of an alert given an event from the probability of an event given an alert. These conditionals are not interchangeable; the event's prior probability also matters.`,
  },
  {
    id: "demo-csp",
    title: "Constraint satisfaction & backtracking",
    topic: "Constraint satisfaction",
    kind: "practice",
    approved: true,
    origin: "sample",
    updatedAt: sampleDate,
    content: `Original demo notes for CourseMentor AI; not official course material.

A constraint satisfaction problem (CSP) has variables, a domain of possible values for each variable, and constraints that specify allowed combinations. A solution is a complete assignment of values satisfying every constraint. Formulating a problem means choosing variables and domains that express the decisions you need to make.

Backtracking search builds a partial assignment, checks constraints, and reverses a choice when it cannot lead to a solution. The minimum-remaining-values heuristic chooses an unassigned variable with the fewest currently legal values. Forward checking removes values from neighboring unassigned variables after a choice; an empty domain signals a dead end.

For an original practice example, assign colors to neighboring regions while requiring adjacent regions to have different colors. Regions are variables, available colors are domains, and adjacent pairs create constraints. A variable-ordering heuristic changes the search order, not which assignments satisfy the constraints.`,
  },
];

export const defaultPolicy: AssistancePolicy = {
  courseName: "CS221",
  allowExamples: true,
  allowHints: true,
  allowCodeWalkthrough: false,
  requireCitations: true,
  referCourseRules: true,
  staffContact: "Ask your course staff on Ed or during office hours.",
};

export const suggestedQuestions = [
  "How is A* different from uniform-cost search?",
  "Help me understand the Bellman equation",
  "What does the Q-learning update mean?",
  "How does Bayes' rule use new evidence?",
  "How do I formulate a constraint satisfaction problem?",
  "Why does uniform-cost search use path cost?",
];
