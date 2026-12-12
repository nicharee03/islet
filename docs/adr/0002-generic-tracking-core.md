# Job tracking is a Template, not code

Job application tracking is the only use of Islet today, but the core is built on generic concepts: Tracker, Item, Stage, Field, Task, Note and Outcome. Job-specific language exists only as data in the "Job Applications" Template. A job-specific model would be faster to build now, but supporting habits, projects or academic goals later would mean a rewrite. Don't add job-specific concepts (an "Interview" or "Company" type, for example) to the core; express them through Templates instead.

When a new kind of Tracker arrives that Stages don't fit, such as habits that repeat instead of progressing, it may add new concepts and new kinds of Milestone. It must never change what existing concepts mean, so existing Trackers keep working untouched.
