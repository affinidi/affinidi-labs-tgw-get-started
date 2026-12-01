package surface.policy

import rego.v1

# Actions permitted through this surface
allowed_actions := {"send:message","SendMessage"}

default allow := false

allow if {
   trust_registry_authorized
   action_permitted
}

deny_reason := "Caller did not pass Trust Registry verification" if {
   not trust_registry_authorized
}

deny_reason := sprintf("A2A action '%s' is not allowed", [a2a_action]) if {
   trust_registry_authorized
   not action_permitted
}

# Deny if any managed_agent or target trust check exists and is not ok
trust_registry_authorized if {
   every r in trust_results("target") { r.ok }
   every r in trust_results("managed_agent") { r.ok }
}

trust_results(kind) := object.get(input, ["trust_check_results", kind], [])

action_permitted if {
   a2a_action in allowed_actions
}

# Extract action from message parts (data kind) or fall back to a2a method
a2a_action := action if {
   some part in input.a2a.message.parts
   part.kind == "data"
   action := part.data.action
   is_string(action)
   action != ""
} else := action if {
   action := input.a2a.method
   is_string(action)
   action != ""
} else := "unknown"
