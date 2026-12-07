# Shiftwise

**AI-enabled student workforce management for hospitality.** A capstone project that matches students to shifts, predicts how many staff each shift needs, and plans fair schedules around classes and exams.

**Live demo:** https://shiftoraa.netlify.app/

## Features

- **Planner:** an interactive weekly schedule with staffing coverage per shift and a match explanation for every assignment.
- **Insights:** a fairness audit showing who gets hours, plus a hypothesis lab that tests the paper's H1–H4 on random scenarios.
- **Research:** the abstract, architecture figure, model summary, hypotheses and limitations.
- Light and dark themes, fully responsive, and works offline with no build step.

## How it works

1. **Match:** scores each student against each job on skills, availability, location and preferences.
2. **Predict:** turns demand forecasts into the number of staff needed per shift.
3. **Allocate:** assigns shifts within availability, rest rules and daily and weekly hour caps.
4. **Explain:** every assignment can be audited for fairness.

## Run locally

Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
```

Then visit http://localhost:8000.

## Project structure

```
index.html      pages: Home, Planner, Insights, Research
css/app.css     styles
js/app.js       interface and interactions
js/engine.js    the model (Eqs. 1–24) and solver
assets/         architecture figure and fonts
```

## Important note

This is a conceptual framework. The simulator uses synthetic data and a simulated-annealing heuristic instead of the integer program proposed in the paper. It illustrates the model and is not empirical validation.

## Paper

*An AI-Enabled Framework for Student Workforce Management in Hospitality*, Lovely Professional University.

## Team

Add your team members here.
