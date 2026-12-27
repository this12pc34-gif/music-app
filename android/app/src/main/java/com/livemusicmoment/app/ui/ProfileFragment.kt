package com.livemusicmoment.app.ui

import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.Toast
import androidx.fragment.app.Fragment
import com.livemusicmoment.app.databinding.FragmentProfileBinding

class ProfileFragment : Fragment() {
    private var _binding: FragmentProfileBinding? = null
    private val binding get() = _binding!!

    override fun onCreateView(
        inflater: LayoutInflater,
        container: ViewGroup?,
        savedInstanceState: Bundle?
    ): View {
        _binding = FragmentProfileBinding.inflate(inflater, container, false)
        return binding.root
    }

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        val host = requireActivity() as AppHost

        binding.profileSignInBtn.setOnClickListener { host.openAuthModal() }
        binding.profileSignOutBtn.setOnClickListener {
            host.repository.logout {
                Toast.makeText(requireContext(), "Signed out", Toast.LENGTH_SHORT).show()
                host.refreshAllTabs()
            }
        }

        binding.loadMetricsBtn.setOnClickListener {
            host.repository.fetchAdminMetrics { res ->
                res.onSuccess { m ->
                    binding.metricsOutput.visibility = View.VISIBLE
                    binding.metricsOutput.text =
                        "Mode: ${m.modeLabel}\n" +
                        "p95 Latency: ${m.p95Ms} ms\n" +
                        "Cache Hit Rate: ${m.cacheHitRate}%\n" +
                        "Circuit Breaker: ${m.circuitState}\n" +
                        "Jobs Completed: ${m.jobsCompleted}"
                }.onFailure { err ->
                    Toast.makeText(requireContext(), err.message ?: "Failed", Toast.LENGTH_SHORT).show()
                }
            }
        }

        binding.saveServerBtn.setOnClickListener {
            val url = binding.serverUrlInput.text.toString().trim()
            if (!url.startsWith("http://") && !url.startsWith("https://")) {
                Toast.makeText(requireContext(), "Enter a valid http:// or https:// URL", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            binding.saveServerBtn.isEnabled = false
            host.repository.testServerConnection(url) { res ->
                binding.saveServerBtn.isEnabled = true
                res.onSuccess { msg ->
                    host.repository.serverBaseUrl = url
                    Toast.makeText(requireContext(), msg, Toast.LENGTH_SHORT).show()
                    refreshProfile()
                    host.refreshAllTabs()
                }.onFailure { err ->
                    Toast.makeText(requireContext(), "Server unreachable: ${err.message}", Toast.LENGTH_LONG).show()
                }
            }
        }

        binding.useOfflineBtn.setOnClickListener {
            host.repository.serverBaseUrl = ""
            binding.serverUrlInput.setText("")
            Toast.makeText(requireContext(), "Switched to Built-in Offline Engine", Toast.LENGTH_SHORT).show()
            refreshProfile()
            host.refreshAllTabs()
        }

        refreshProfile()
    }

    fun refreshProfile() {
        val b = _binding ?: return
        val host = activity as? AppHost ?: return
        val user = host.repository.getCurrentUser()

        if (user == null) {
            b.profileRoleBadge.text = "NOT SIGNED IN"
            b.profileName.text = "Guest Session"
            b.profileEmail.text = "Sign in to unlock playlists, offline downloads, and admin metrics."
            b.profileSignInBtn.visibility = View.VISIBLE
            b.profileSignOutBtn.visibility = View.GONE
            b.adminPanel.visibility = View.GONE
        } else {
            b.profileRoleBadge.text = user.role.uppercase()
            b.profileName.text = user.displayName
            b.profileEmail.text = user.email
            b.profileSignInBtn.visibility = View.GONE
            b.profileSignOutBtn.visibility = View.VISIBLE
            b.adminPanel.visibility = if (user.role == "admin") View.VISIBLE else View.GONE
        }

        val serverUrl = host.repository.serverBaseUrl
        if (serverUrl.isNotBlank()) {
            b.serverModeStatus.text = "Connected Server: $serverUrl"
            if (b.serverUrlInput.text.isNullOrBlank()) {
                b.serverUrlInput.setText(serverUrl)
            }
        } else {
            b.serverModeStatus.text = "Active: Built-in Offline Engine (140 tracks)"
        }
    }

    override fun onDestroyView() {
        super.onDestroyView()
        _binding = null
    }
}
