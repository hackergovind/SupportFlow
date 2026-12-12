# Use a modular monolith for the MVP

SupportFlow will ship as one NestJS backend organized into feature modules. This keeps deployment and operational complexity low while preserving clear ownership boundaries; split services only when measured scaling or team ownership needs justify the cost.