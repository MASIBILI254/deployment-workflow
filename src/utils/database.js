import { supabase, supabaseService } from "../config/supabase.js";

// Users
export const getUserById = async (id) => {
  const { data, error } = await supabase
    .from("users")
    .select("*")
    .eq("id", id)
    .single();
  return { data, error };
};

export const getUserByEmail = async (email) => {
  const { data, error } = await supabase
    .from("staff")
    .select("*")
    .eq("email", email)
    .maybeSingle();
  return { data, error };
};
export const getUserBYEmail = async (email) => {
  const { data, error } = await supabase
    .from("users")
    .select("*")
    .eq("email", email)
    .maybeSingle();
  return { data, error };
};
export const createUser = async (userData) => {
  const { data, error } = await supabaseService
    .from("users")
    .insert([userData])
    .select()
    .single();
  return { data, error };
};
export async function getUserByResetTokenHash(tokenHash) {
  return await supabase
    .from("users")
    .select("id, reset_token_expiry")
    .eq("reset_token_hash", tokenHash)
    .maybeSingle();
}

export const updateUser = async (id, updates) => {
  const { data, error } = await supabase
    .from("users")
    .update(updates)
    .eq("id", id)
    .select()
    .maybeSingle();
  return { data, error };
};

// Organizations
export const getOrganizations = async (filters = {}) => {
  let query = supabase.from("organizations").select("*");

  if (filters.status) {
    query = query.eq("status", filters.status);
  }

  const { data, error } = await query;
  return { data, error };
};

export const getOrganizationById = async (id) => {
  const { data, error } = await supabase
    .from("organizations")
    .select("*")
    .eq("id", id)
    .single();
  return { data, error };
};

export const createOrganization = async (orgData) => {
  const { data, error } = await supabase
    .from("organizations")
    .insert([orgData])
    .select()
    .single();
  return { data, error };
};

export const updateOrganization = async (id, updates) => {
  const { data, error } = await supabase
    .from("organizations")
    .update(updates)
    .eq("id", id)
    .select()
    .single();
  return { data, error };
};

// Branches
export const getBranches = async (orgId) => {
  const { data, error } = await supabase
    .from("branches")
    .select("*")
    .eq("organization_id", orgId);
  return { data, error };
};

export const getBranchById = async (id) => {
  const { data, error } = await supabase
    .from("branches")
    .select("*")
    .eq("id", id)
    .single();
  return { data, error };
};

export const createBranch = async (branchData) => {
  const { data, error } = await supabase
    .from("branches")
    .insert([branchData])
    .select()
    .single();
  return { data, error };
};

export const updateBranch = async (id, updates) => {
  const { data, error } = await supabase
    .from("branches")
    .update(updates)
    .eq("id", id)
    .select()
    .single();
  return { data, error };
};
//delete branch
export const deleteBranch = async (id) => {
  const { data, error } = await supabase.from("branches").delete().eq("id", id);
  return { data, error };
};

// Staff
export const getStaff = async (filters = {}) => {
  let query = supabase.from("staff").select("*");

  if (filters.organizationId) {
    query = query.eq("organizationId", filters.organizationId);
  }
  if (filters.branchId) {
    query = query.eq("branchId", filters.branchId);
  }
  if (filters.status) {
    query = query.eq("status", filters.status);
  }

  const { data, error } = await query;
  return { data, error };
};

export const getStaffById = async (id) => {
  const { data, error } = await supabase
    .from("users")
    .select("*")
    .eq("id", id)
    .single();
  return { data, error };
};

export const createStaff = async (staffData) => {
  const { data, error } = await supabase
    .from("users")
    .insert([staffData])
    .select()
    .single();
  return { data, error };
};

export const updateStaff = async (id, updates) => {
  const { data, error } = await supabase
    .from("users")
    .update(updates)
    .eq("id", id)
    .select()
    .single();
  return { data, error };
};

export const getStaffByOrganizationId = async (orgId) => {
  const { data, error } = await supabase
    .from("users")
    .select(`
      name,
      email,
      role,
      status,
      counters (
        id,
        name
      ),
      branches (
        name,
        location
      )
    `)
    .eq("organization_id", orgId);

  return { data, error };
};
//getting staff by email
export const getStaffByEmail = async (email) => {
  const { data, error } = await supabase
    .from("users")
    .select("*")
    .eq("email", email)
    .single();
  return { data, error };
};
//get staff by branch id
export const getStaffByBranchId = async (branchId) => {
  const { data, error } = await supabase
    .from("users")
    .select("*")
    .eq("branch_id", branchId);
  return { data, error };
}
//get staff branch
export const getStaffBranch = async (userId) => {
  const { data, error } = await supabase
    .from("users")
    .select(`branches (id,name, location)`)
    .eq("id", userId)
    .single();
  return { data, error };
}


//counters
 //create counter
export const createCounter = async (counterData) => {
  const { data, error } = await supabase
    .from("counters")
    .insert([counterData])
    .select()
    .single();
  return { data, error };
};
//get counter by name
 export const getCounterByName = async (name, branchId) => {
  const { data, error } = await supabase
    .from("counters")
    .select("*")
    .eq("name", name)
    .eq("branch_id", branchId)
    .maybeSingle();
  return { data, error };
};
//get counter by organization id
export const getCountersByOrgAndBranch = async (orgId) => {
  const { data, error } = await supabase
    .from("counters")
    .select("*")
    .eq("organization_id", orgId);
  return { data, error };
};

// Devices
export const getDevices = async (filters = {}) => {
  let query = supabase.from("devices").select("*");

  if (filters.organizationId) {
    query = query.eq("organizationId", filters.organizationId);
  }
  if (filters.branchId) {
    query = query.eq("branchId", filters.branchId);
  }
  if (filters.status) {
    query = query.eq("status", filters.status);
  }

  const { data, error } = await query;
  return { data, error };
};

export const getDeviceById = async (id) => {
  const { data, error } = await supabase
    .from("devices")
    .select("*")
    .eq("id", id)
    .single();
  return { data, error };
};

export const createDevice = async (deviceData) => {
  const { data, error } = await supabase
    .from("devices")
    .insert([deviceData])
    .select()
    .single();
  return { data, error };
};

export const updateDevice = async (id, updates) => {
  const { data, error } = await supabase
    .from("devices")
    .update(updates)
    .eq("id", id)
    .select()
    .single();
  return { data, error };
};

// Services
export const getServices = async (orgId) => {
  const { data, error } = await supabase
    .from("services")
    .select("*")
    .eq("organization_id", orgId);
  return { data, error };
};

export const createService = async (serviceData) => {
  const { data, error } = await supabase
    .from("services")
    .insert([serviceData])
    .select()
    .single();
  return { data, error };
};

export const updateService = async (id, updates) => {
  const { data, error } = await supabase
    .from("services")
    .update(updates)
    .eq("id", id)
    .select()
    .single();
  return { data, error };
};

export const deleteService = async (id) => {
  const { data, error } = await supabase.from("services").delete().eq("id", id);
  return { data, error };
};
//get service by organization id
export const getServiceByOrgAndBranch = async (orgId, branchId) => {
  const { data, error } = await supabase
    .from("services")
    .select("*")
    .eq("organization_id", orgId)
    .eq("branch_id", branchId);
  return { data, error };
};
//get service by id
export const getServiceById = async (id) => {
  const { data, error } = await supabase
    .from("services")
    .select("*")
    .eq("id", id)
    .single()
    ;
  return { data, error };
};


// Tickets
export const getTickets = async (filters = {}) => {
  let query = supabase.from("tickets").select("*");

  if (filters.branchId) {
    query = query.eq("branch_id", filters.branchId);
  }
  if (filters.status) {
    query = query.eq("status", filters.status);
  }
  if (filters.organizationId) {
    query = query.eq("organizationId", filters.organizationId);
  }

  const { data, error } = await query.order("created_at", { ascending: false });
  return { data, error };
};
//get tickets for a specific user
export const getTicketsByUserId = async (userId) => {
  const { data, error } = await supabase
    .from("tickets")
    .select("*")
    .eq("user_id", userId);
  return { data, error };
};

export const createTicket = async (ticketData) => {
  const { data, error } = await supabase
    .from("tickets")
    .insert([ticketData])
    .select()
    .single();
  return { data, error };
};

export const updateTicket = async (id, updates) => {
    try {
        const { data, error } = await supabase
            .from('tickets')
            .update(updates)
            .eq('id', id)
            .select();

        if (error) {
            console.error('Update ticket error:', error);

            return {
                data: null,
                error
            };
        }

        if (!data || data.length === 0) {
            const notFoundError = new Error(
                `Ticket ${id} was not found or could not be updated`
            );

            console.error(notFoundError.message);

            return {
                data: null,
                error: notFoundError
            };
        }

        return {
            data: data[0],
            error: null
        };

    } catch (error) {
        console.error('Update ticket exception:', error);

        return {
            data: null,
            error
        };
    }
};
// delete ticket
export const deleteTicket = async (id) => {
  const { data, error } = await supabase.from("tickets").delete().eq("id", id);
  return { data, error };
};
//call next ticket for a specific branch
export const callNextTicket = async (branchId) => {
  const { data, error } = await supabase
    .from("tickets")
    .select("*")
    .eq("branch_id", branchId)
    .in("status", ["waiting"])
    .order("created_at", { ascending: true })
    .limit(1);
  return { data, error };
};
// Queue
export const getQueueStatus = async (branchId) => {
  const { data, error } = await supabase
    .from("tickets")
    .select("status, COUNT(*)")
    .eq("branchId", branchId)
    .eq("date", new Date().toISOString().split("T")[0])
    .in("status", ["waiting", "serving", "completed", "cancelled"]);
  return { data, error };
};
//get live queue for a specific branch
export const getLiveQueue = async (branchId) => {
  const { data, error } = await supabase
    .from("tickets")
    .select("*")
    .eq("branch_id", branchId)
    .in("status", ["waiting", "serving"]);
  return { data, error };
};
//get queue for a specific counter
export const getQueueByCounter = async (counterId) => {
  const { data, error } = await supabase
    .from("tickets")
    .select(`*,branches (name, location), counters (name,code)`)
    .eq("counter", counterId)
    .in("status", ["waiting", "serving"]);
  return { data, error };
}
// Audit Logs
export const createAuditLog = async (logData) => {
  const { data, error } = await supabase
    .from("audit_logs")
    .insert([logData])
    .select()
    .single();
  return { data, error };
};

export const getAuditLogs = async (filters = {}, limit = 100) => {
  let query = supabase.from("audit_logs").select("*");

  if (filters.organizationId) {
    query = query.eq("organizationId", filters.organizationId);
  }
  if (filters.userId) {
    query = query.eq("userId", filters.userId);
  }
  if (filters.action) {
    query = query.eq("action", filters.action);
  }

  const { data, error } = await query
    .order("timestamp", { ascending: false })
    .limit(limit);
  return { data, error };
};

// Notifications
export const createNotification = async (notificationData) => {
  const { data, error } = await supabase
    .from("notifications")
    .insert([notificationData])
    .select()
    .single();
  return { data, error };
};

export const getNotifications = async (userId) => {
  const { data, error } = await supabase
    .from("notifications")
    .select("*")
    .eq("userId", userId)
    .order("createdAt", { ascending: false });
  return { data, error };
};

export const updateNotification = async (id, updates) => {
  const { data, error } = await supabase
    .from("notifications")
    .update(updates)
    .eq("id", id)
    .select()
    .single();
  return { data, error };
};
